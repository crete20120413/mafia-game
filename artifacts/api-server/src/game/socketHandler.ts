import { Server, Socket } from "socket.io";
import {
  createRoom,
  getRoom,
  joinRoom,
  removePlayer,
  updateSettings,
  startGame,
  resetRoomToLobby,
  processNightActions,
  processVote,
  checkWinCondition,
  getRoomPublicState,
} from "./gameManager.js";
import { RoleName, ROLE_DEFINITIONS } from "./types.js";
import type { Player } from "./types.js";
import { logger } from "../lib/logger.js";

const NIGHT_DURATION = 30000;
const DAY_DURATION = 60000;
const VOTE_DURATION = 30000;

const playerRooms = new Map<string, string>();

function sendSpectatorRoles(io: Server, roomCode: string, playerId: string): void {
  const room = getRoom(roomCode);
  if (!room) return;
  const allRoles = Array.from(room.players.values()).map((p) => ({
    id: p.id,
    name: p.name,
    role: p.role,
    team: p.team,
    isAlive: p.isAlive,
  }));
  io.to(playerId).emit("spectator_roles", { allRoles });
}

export function setupSocketHandlers(io: Server): void {
  io.on("connection", (socket: Socket) => {
    logger.info({ socketId: socket.id }, "Client connected");

    socket.on("create_room", ({ playerName }: { playerName: string }) => {
      try {
        const room = createRoom(socket.id, playerName);
        playerRooms.set(socket.id, room.roomCode);
        socket.join(room.roomCode);
        socket.emit("room_joined", {
          roomCode: room.roomCode,
          playerId: socket.id,
          roomState: getRoomPublicState(room, socket.id),
        });
        socket.emit("role_info", { role: undefined });
        logger.info({ roomCode: room.roomCode, playerName }, "Room created");
      } catch (err) {
        socket.emit("error", { message: "방 생성에 실패했습니다." });
      }
    });

    socket.on("join_room", ({ roomCode, playerName }: { roomCode: string; playerName: string }) => {
      const result = joinRoom(roomCode.toUpperCase(), socket.id, playerName);
      if (!result.success) {
        socket.emit("error", { message: result.error });
        return;
      }
      playerRooms.set(socket.id, roomCode.toUpperCase());
      socket.join(roomCode.toUpperCase());
      socket.emit("room_joined", {
        roomCode: roomCode.toUpperCase(),
        playerId: socket.id,
        roomState: getRoomPublicState(result.room!, socket.id),
      });
      io.to(roomCode.toUpperCase()).emit("room_update", getRoomPublicState(result.room!, undefined));
      logger.info({ roomCode, playerName }, "Player joined room");
    });

    socket.on("update_settings", ({
      mafiaCount,
      neutralCount,
      selectedMafiaRoles,
      selectedNeutralRoles,
      selectedCitizenRoles,
    }: {
      mafiaCount: number;
      neutralCount: number;
      selectedMafiaRoles: RoleName[];
      selectedNeutralRoles: RoleName[];
      selectedCitizenRoles: RoleName[];
    }) => {
      const roomCode = playerRooms.get(socket.id);
      if (!roomCode) return;
      const room = getRoom(roomCode);
      if (!room || room.hostId !== socket.id) return;

      const result = updateSettings(roomCode, mafiaCount, neutralCount, selectedMafiaRoles, selectedNeutralRoles, selectedCitizenRoles ?? ["경찰", "의사"]);
      if (!result.success) {
        socket.emit("error", { message: result.error });
        return;
      }
      io.to(roomCode).emit("room_update", getRoomPublicState(room));
    });

    socket.on("start_game", () => {
      const roomCode = playerRooms.get(socket.id);
      if (!roomCode) return;
      const room = getRoom(roomCode);
      if (!room || room.hostId !== socket.id) return;
      if (room.status !== "waiting") {
        socket.emit("error", { message: "이미 시작된 게임입니다." });
        return;
      }
      if (room.players.size < 4) {
        socket.emit("error", { message: "게임을 시작하려면 최소 4명이 필요합니다." });
        return;
      }

      startGame(room);
      io.to(roomCode).emit("game_started", getRoomPublicState(room));

      room.players.forEach((player, playerId) => {
        const roleInfo = player.role ? ROLE_DEFINITIONS[player.role] : undefined;
        const mafiaTeam =
          player.team === "mafia"
            ? Array.from(room.players.values())
                .filter((p) => p.team === "mafia")
                .map((p) => ({ id: p.id, name: p.name, role: p.role }))
            : undefined;

        io.to(playerId).emit("role_assigned", {
          role: player.role,
          team: player.team,
          description: roleInfo?.description,
          ability: roleInfo?.ability,
          mafiaTeam,
        });
      });

      startNightPhase(io, roomCode);
    });

    socket.on("reset_room", () => {
      const roomCode = playerRooms.get(socket.id);
      if (!roomCode) return;
      const room = getRoom(roomCode);
      if (!room || room.hostId !== socket.id) return;
      if (room.status !== "finished") return;

      resetRoomToLobby(room);
      io.to(roomCode).emit("room_reset", { roomState: getRoomPublicState(room) });
      logger.info({ roomCode }, "Room reset to lobby");
    });

    socket.on("night_action", ({ targetId }: { targetId: string | null }) => {
      const roomCode = playerRooms.get(socket.id);
      if (!roomCode) return;
      const room = getRoom(roomCode);
      if (!room || room.phase !== "night") return;

      const player = room.players.get(socket.id);
      if (!player || !player.isAlive) return;

      switch (player.role) {
        case "마피아":
        case "스파이":
        case "폭탄마":
        case "저격수":
          if (targetId) room.nightActions.mafiaTarget = targetId;
          break;
        case "암살자":
          if (targetId) {
            room.nightActions.mafiaTarget = targetId;
            room.nightActions.assassinTarget = targetId;
          }
          break;
        case "독살자":
          if (targetId) room.nightActions.poisonTarget = targetId;
          break;
        case "의사":
          if (targetId) room.nightActions.doctorTarget = targetId;
          break;
        case "경찰":
          if (targetId) room.nightActions.policeTarget = targetId;
          break;
        case "연쇄살인마":
          if (targetId) room.nightActions.serialKillerTarget = targetId;
          break;
        case "보디가드":
          if (targetId) room.nightActions.bodyguardTarget = targetId;
          break;
      }

      socket.emit("action_confirmed", { message: "행동이 제출되었습니다." });
    });

    socket.on("vote", ({ targetId }: { targetId: string | null }) => {
      const roomCode = playerRooms.get(socket.id);
      if (!roomCode) return;
      const room = getRoom(roomCode);
      if (!room || room.phase !== "vote") return;

      const player = room.players.get(socket.id);
      if (!player || !player.isAlive) return;

      if (targetId === null) {
        room.votes.delete(socket.id);
      } else {
        room.votes.set(socket.id, targetId);
      }

      const voteCount = room.votes.size;
      const aliveCount = Array.from(room.players.values()).filter((p) => p.isAlive).length;

      io.to(roomCode).emit("vote_update", {
        votes: Object.fromEntries(room.votes),
        voteCount,
        aliveCount,
      });

      if (voteCount >= aliveCount) {
        if (room.phaseTimer) clearTimeout(room.phaseTimer);
        io.to(roomCode).emit("vote_complete", { countdown: 3 });
        room.phaseTimer = setTimeout(() => {
          endVotePhase(io, roomCode);
        }, 3000);
      }
    });

    socket.on("detective_action", ({ target1Id, target2Id }: { target1Id: string; target2Id: string }) => {
      const roomCode = playerRooms.get(socket.id);
      if (!roomCode) return;
      const room = getRoom(roomCode);
      if (!room || room.phase !== "night") return;

      const player = room.players.get(socket.id);
      if (!player || !player.isAlive || player.role !== "탐정") return;

      room.nightActions.detectiveTarget1 = target1Id;
      room.nightActions.detectiveTarget2 = target2Id;
      socket.emit("action_confirmed", { message: "탐정 조사가 제출되었습니다." });
    });

    socket.on("sniper_shot", ({ targetId }: { targetId: string }) => {
      const roomCode = playerRooms.get(socket.id);
      if (!roomCode) return;
      const room = getRoom(roomCode);
      if (!room || room.phase !== "day") return;

      const player = room.players.get(socket.id);
      if (!player || !player.isAlive || player.role !== "저격수") return;
      if (room.sniperUsed) return;

      const target = room.players.get(targetId);
      if (!target || !target.isAlive) return;

      target.isAlive = false;
      room.sniperUsed = true;

      io.to(roomCode).emit("chat_message", {
        senderId: "system",
        senderName: "시스템",
        message: `저격수가 ${target.name}님을 사살했습니다!`,
        timestamp: Date.now(),
      });
      io.to(roomCode).emit("room_update", getRoomPublicState(room));

      room.players.forEach((p, pid) => {
        if (!p.isAlive) sendSpectatorRoles(io, roomCode, pid);
      });

      const winResult = checkWinCondition(room);
      if (winResult.gameOver) {
        endGame(io, roomCode, winResult.winner!, winResult.winnerTeam!);
      }
    });

    socket.on("reporter_reveal", ({ targetId }: { targetId: string }) => {
      const roomCode = playerRooms.get(socket.id);
      if (!roomCode) return;
      const room = getRoom(roomCode);
      if (!room || room.phase !== "day") return;

      const player = room.players.get(socket.id);
      if (!player || !player.isAlive || player.role !== "기자") return;
      if (room.reporterReveal) return;

      const target = room.players.get(targetId);
      if (!target || !target.isAlive || !target.role) return;

      room.reporterReveal = {
        reporterId: socket.id,
        targetId,
        role: target.role,
      };

      io.to(roomCode).emit("reporter_revealed", {
        reporterName: player.name,
        targetName: target.name,
        role: target.role,
        team: target.team,
      });
    });

    socket.on("chat", ({ message }: { message: string }) => {
      const roomCode = playerRooms.get(socket.id);
      if (!roomCode) return;
      const room = getRoom(roomCode);
      if (!room) return;

      const player = room.players.get(socket.id);
      if (!player) return;

      const isDead = !player.isAlive;

      const canChat =
        isDead ||
        room.phase === "day" ||
        room.phase === "vote" ||
        room.phase === "waiting" ||
        (room.phase === "night" && player.team === "mafia");

      if (!canChat) {
        socket.emit("error", { message: "지금은 채팅할 수 없습니다." });
        return;
      }

      if (!isDead && room.phase === "night" && player.team === "mafia") {
        room.players.forEach((p, pid) => {
          if (p.team === "mafia") {
            io.to(pid).emit("chat_message", {
              senderId: socket.id,
              senderName: `[마피아] ${player.name}`,
              message,
              timestamp: Date.now(),
              isMafiaChat: true,
              isDead: false,
            });
          }
        });
      } else if (isDead) {
        room.players.forEach((p, pid) => {
          if (!p.isAlive) {
            io.to(pid).emit("chat_message", {
              senderId: socket.id,
              senderName: player.name,
              message,
              timestamp: Date.now(),
              isMafiaChat: false,
              isDead: true,
            });
          }
        });
      } else {
        io.to(roomCode).emit("chat_message", {
          senderId: socket.id,
          senderName: player.name,
          message,
          timestamp: Date.now(),
          isMafiaChat: false,
          isDead: false,
        });
      }
    });

    socket.on("skip_request", () => {
      const roomCode = playerRooms.get(socket.id);
      if (!roomCode) return;
      const room = getRoom(roomCode);
      if (!room) return;
      if (room.phase !== "night" && room.phase !== "day") return;

      const player = room.players.get(socket.id);
      if (!player || !player.isAlive) return;

      room.skipRequests.add(socket.id);

      const aliveCount = Array.from(room.players.values()).filter((p) => p.isAlive).length;

      io.to(roomCode).emit("skip_status", {
        count: room.skipRequests.size,
        total: aliveCount,
      });

      if (room.skipRequests.size >= aliveCount) {
        if (room.phaseTimer) clearTimeout(room.phaseTimer);
        if (room.phase === "night") {
          endNightPhase(io, roomCode);
        } else if (room.phase === "day") {
          startVotePhase(io, roomCode);
        }
      }
    });

    socket.on("request_room_state", () => {
      const roomCode = playerRooms.get(socket.id);
      if (!roomCode) return;
      const room = getRoom(roomCode);
      if (!room) return;

      const player = room.players.get(socket.id);
      if (!player) return;

      socket.emit("room_joined", {
        roomCode: room.roomCode,
        playerId: socket.id,
        roomState: getRoomPublicState(room, socket.id),
      });

      if (room.status === "playing" && player.role) {
        const roleInfo = ROLE_DEFINITIONS[player.role];
        const mafiaTeam =
          player.team === "mafia"
            ? Array.from(room.players.values())
                .filter((p) => p.team === "mafia")
                .map((p) => ({ id: p.id, name: p.name, role: p.role }))
            : undefined;
        socket.emit("role_assigned", {
          role: player.role,
          team: player.team,
          description: roleInfo?.description,
          ability: roleInfo?.ability,
          mafiaTeam,
        });
      }
    });

    socket.on("disconnect", () => {
      const roomCode = playerRooms.get(socket.id);
      playerRooms.delete(socket.id);

      if (roomCode) {
        const room = removePlayer(roomCode, socket.id);
        if (room) {
          io.to(roomCode).emit("room_update", getRoomPublicState(room));
          io.to(roomCode).emit("chat_message", {
            senderId: "system",
            senderName: "시스템",
            message: "플레이어가 퇴장했습니다.",
            timestamp: Date.now(),
          });
        }
      }
      logger.info({ socketId: socket.id }, "Client disconnected");
    });
  });
}

function startNightPhase(io: Server, roomCode: string): void {
  const room = getRoom(roomCode);
  if (!room) return;

  room.phase = "night";
  room.reporterReveal = undefined;
  room.skipRequests = new Set();
  room.nightActions = {};
  io.to(roomCode).emit("phase_change", {
    phase: "night",
    round: room.round,
    duration: NIGHT_DURATION,
    roomState: getRoomPublicState(room),
  });

  room.phaseTimer = setTimeout(() => {
    endNightPhase(io, roomCode);
  }, NIGHT_DURATION);
}

function endNightPhase(io: Server, roomCode: string): void {
  const room = getRoom(roomCode);
  if (!room) return;

  const messages = processNightActions(room);
  room.lastNightResult = messages;

  messages.forEach((msg) => room.log.push(`[${room.round}라운드 밤] ${msg}`));

  const winResult = checkWinCondition(room);
  if (winResult.gameOver) {
    endGame(io, roomCode, winResult.winner!, winResult.winnerTeam!);
    return;
  }

  const police = Array.from(room.players.values()).find((p) => p.role === "경찰" && p.isAlive);
  if (police && room.nightActions.policeResult) {
    const result = room.nightActions.policeResult;
    const target = room.players.get(result.targetId);
    if (target) {
      io.to(police.id).emit("police_result", {
        targetName: target.name,
        isMafia: result.isMafia,
      });
    }
  }

  const detective = Array.from(room.players.values()).find((p) => p.role === "탐정" && p.isAlive);
  if (detective && room.nightActions.detectiveResult) {
    const dr = room.nightActions.detectiveResult;
    const t1 = room.players.get(dr.target1Id);
    const t2 = room.players.get(dr.target2Id);
    if (t1 && t2) {
      io.to(detective.id).emit("detective_result", {
        target1Name: t1.name,
        target2Name: t2.name,
        sameTeam: dr.sameTeam,
      });
    }
  }

  io.to(roomCode).emit("night_result", {
    messages,
    roomState: getRoomPublicState(room),
  });

  room.players.forEach((player, playerId) => {
    if (!player.isAlive) {
      sendSpectatorRoles(io, roomCode, playerId);
    }
  });

  startDayPhase(io, roomCode);
}

function startDayPhase(io: Server, roomCode: string): void {
  const room = getRoom(roomCode);
  if (!room) return;

  room.phase = "day";
  room.votes = new Map();
  room.skipRequests = new Set();
  io.to(roomCode).emit("phase_change", {
    phase: "day",
    round: room.round,
    duration: DAY_DURATION,
    roomState: getRoomPublicState(room),
  });

  room.phaseTimer = setTimeout(() => {
    startVotePhase(io, roomCode);
  }, DAY_DURATION);
}

function startVotePhase(io: Server, roomCode: string): void {
  const room = getRoom(roomCode);
  if (!room) return;

  room.phase = "vote";
  room.votes = new Map();
  io.to(roomCode).emit("phase_change", {
    phase: "vote",
    round: room.round,
    duration: VOTE_DURATION,
    roomState: getRoomPublicState(room),
  });

  room.phaseTimer = setTimeout(() => {
    endVotePhase(io, roomCode);
  }, VOTE_DURATION);
}

function endVotePhase(io: Server, roomCode: string): void {
  const room = getRoom(roomCode);
  if (!room) return;

  const result = processVote(room);
  result.messages.forEach((msg) => room.log.push(`[${room.round}라운드 낮] ${msg}`));

  // Send spectator roles for all newly dead players (eliminated + extra deaths)
  const newDeadIds = new Set<string>();
  if (result.eliminated) newDeadIds.add(result.eliminated.id);
  result.extraDeaths.forEach((p: Player) => newDeadIds.add(p.id));
  newDeadIds.forEach((id) => sendSpectatorRoles(io, roomCode, id));

  if (result.eliminated?.role === "광대") {
    io.to(roomCode).emit("vote_result", {
      messages: [...result.messages, "광대가 처형되어 광대의 승리입니다!"],
      roomState: getRoomPublicState(room),
      jokerWin: true,
    });
    endGame(io, roomCode, "광대", "neutral");
    return;
  }

  io.to(roomCode).emit("vote_result", {
    messages: result.messages,
    isTie: result.isTie,
    eliminated: result.eliminated
      ? { id: result.eliminated.id, name: result.eliminated.name, role: result.eliminated.role }
      : null,
    roomState: getRoomPublicState(room),
  });

  room.players.forEach((player, playerId) => {
    if (!player.isAlive && !newDeadIds.has(playerId)) {
      sendSpectatorRoles(io, roomCode, playerId);
    }
  });

  const winResult = checkWinCondition(room);
  if (winResult.gameOver) {
    endGame(io, roomCode, winResult.winner!, winResult.winnerTeam!);
    return;
  }

  room.round++;
  startNightPhase(io, roomCode);
}

function endGame(io: Server, roomCode: string, winner: string, winnerTeam: string): void {
  const room = getRoom(roomCode);
  if (!room) return;

  room.status = "finished";
  room.phase = "finished";
  room.winner = winner;

  const allRoles = Array.from(room.players.values()).map((p) => ({
    id: p.id,
    name: p.name,
    role: p.role,
    team: p.team,
    isAlive: p.isAlive,
  }));

  // Bonus winners: 생존자 (alive at end), 배신자 (alive when mafia wins)
  const bonusWinners: { id: string; name: string; role: string }[] = [];
  room.players.forEach((p) => {
    if (!p.isAlive) return;
    if (p.role === "생존자") {
      bonusWinners.push({ id: p.id, name: p.name, role: p.role });
    }
    if (p.role === "배신자" && winnerTeam === "mafia") {
      bonusWinners.push({ id: p.id, name: p.name, role: p.role });
    }
  });

  io.to(roomCode).emit("game_over", {
    winner,
    winnerTeam,
    allRoles,
    bonusWinners,
    roomState: getRoomPublicState(room),
  });
}
