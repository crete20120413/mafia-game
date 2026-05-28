import { GameRoom, Player, RoleName, ROLE_DEFINITIONS, NightActions } from "./types.js";

const rooms = new Map<string, GameRoom>();

function generateRoomCode(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function createRoom(hostId: string, hostName: string): GameRoom {
  let roomCode = generateRoomCode();
  while (rooms.has(roomCode)) {
    roomCode = generateRoomCode();
  }

  const host: Player = {
    id: hostId,
    name: hostName,
    isAlive: true,
    isHost: true,
  };

  const room: GameRoom = {
    roomCode,
    players: new Map([[hostId, host]]),
    hostId,
    status: "waiting",
    phase: "waiting",
    round: 0,
    mafiaCount: 1,
    neutralCount: 0,
    selectedMafiaRoles: ["마피아"],
    selectedNeutralRoles: [],
    selectedCitizenRoles: ["경찰", "의사"],
    nightActions: {},
    votes: new Map(),
    skipRequests: new Set(),
    log: [],
    lastNightResult: [],
  };

  rooms.set(roomCode, room);
  return room;
}

export function getRoom(roomCode: string): GameRoom | undefined {
  return rooms.get(roomCode);
}

export function joinRoom(
  roomCode: string,
  playerId: string,
  playerName: string
): { success: boolean; error?: string; room?: GameRoom } {
  const room = rooms.get(roomCode);
  if (!room) return { success: false, error: "방을 찾을 수 없습니다." };
  if (room.status !== "waiting") return { success: false, error: "이미 시작된 게임입니다." };
  if (room.players.size >= 12) return { success: false, error: "방이 꽉 찼습니다. (최대 12명)" };

  const nameExists = Array.from(room.players.values()).some((p) => p.name === playerName);
  if (nameExists) return { success: false, error: "이미 사용 중인 닉네임입니다." };

  room.players.set(playerId, {
    id: playerId,
    name: playerName,
    isAlive: true,
    isHost: false,
  });

  return { success: true, room };
}

export function removePlayer(roomCode: string, playerId: string): GameRoom | undefined {
  const room = rooms.get(roomCode);
  if (!room) return undefined;
  room.players.delete(playerId);
  if (room.players.size === 0) {
    rooms.delete(roomCode);
    return undefined;
  }
  if (room.hostId === playerId) {
    const newHost = room.players.values().next().value;
    if (newHost) {
      newHost.isHost = true;
      room.hostId = newHost.id;
    }
  }
  return room;
}

export function updateSettings(
  roomCode: string,
  mafiaCount: number,
  neutralCount: number,
  selectedMafiaRoles: RoleName[],
  selectedNeutralRoles: RoleName[],
  selectedCitizenRoles: RoleName[]
): { success: boolean; error?: string } {
  const room = rooms.get(roomCode);
  if (!room) return { success: false, error: "방을 찾을 수 없습니다." };

  const totalPlayers = room.players.size;
  if (mafiaCount + neutralCount >= totalPlayers) {
    return { success: false, error: "마피아+중립 수가 전체 플레이어보다 적어야 합니다." };
  }

  room.mafiaCount = mafiaCount;
  room.neutralCount = neutralCount;
  room.selectedMafiaRoles = selectedMafiaRoles;
  room.selectedNeutralRoles = selectedNeutralRoles;
  room.selectedCitizenRoles = selectedCitizenRoles.length > 0 ? selectedCitizenRoles : ["시민"];
  return { success: true };
}

export function assignRoles(room: GameRoom): void {
  const playerIds = Array.from(room.players.keys());
  shuffleArray(playerIds);

  const mafiaRoles: RoleName[] = [];
  const neutralRoles: RoleName[] = [];

  for (let i = 0; i < room.mafiaCount; i++) {
    mafiaRoles.push(room.selectedMafiaRoles[i % room.selectedMafiaRoles.length]);
  }
  for (let i = 0; i < room.neutralCount; i++) {
    neutralRoles.push(room.selectedNeutralRoles[i % room.selectedNeutralRoles.length]);
  }

  const citizenCount = playerIds.length - room.mafiaCount - room.neutralCount;
  const citizenRoles: RoleName[] = [];

  const specialRoles = (room.selectedCitizenRoles ?? ["경찰", "의사"]).filter(r => r !== "시민");
  for (const role of specialRoles) {
    if (citizenRoles.length < citizenCount) citizenRoles.push(role);
  }
  while (citizenRoles.length < citizenCount) citizenRoles.push("시민");

  const allRoles: RoleName[] = [...mafiaRoles, ...neutralRoles, ...citizenRoles];
  shuffleArray(allRoles);

  playerIds.forEach((id, index) => {
    const player = room.players.get(id)!;
    player.role = allRoles[index];
    player.team = ROLE_DEFINITIONS[allRoles[index]].team;
  });
}

export function startGame(room: GameRoom): void {
  room.status = "playing";
  room.round = 1;
  room.phase = "night";
  room.nightActions = {};
  room.votes = new Map();
  room.log = [];
  room.lastNightResult = [];
  assignRoles(room);
}

export function processNightActions(room: GameRoom): string[] {
  const messages: string[] = [];
  const { nightActions } = room;

  let mafiaKillId = nightActions.mafiaTarget;
  const doctorSaveId = nightActions.doctorTarget;
  const serialKillId = nightActions.serialKillerTarget;
  const assassinTargetId = nightActions.assassinTarget;

  const serialKiller = Array.from(room.players.values()).find((p) => p.role === "연쇄살인마" && p.isAlive);

  if (serialKillId) {
    if (mafiaKillId === serialKiller?.id) {
      mafiaKillId = undefined;
      messages.push("연쇄살인마가 마피아의 공격을 막아냈습니다!");
    }
    const target = room.players.get(serialKillId);
    if (target && target.isAlive) {
      target.isAlive = false;
      messages.push(`${target.name}님이 연쇄살인마에게 희생되었습니다.`);
    }
  }

  if (mafiaKillId) {
    const target = room.players.get(mafiaKillId);
    if (target && target.isAlive) {
      if (doctorSaveId === mafiaKillId) {
        messages.push(`의사가 ${target.name}님을 살렸습니다!`);
      } else {
        target.isAlive = false;
        messages.push(`${target.name}님이 마피아에게 희생되었습니다.`);
      }
    }
  }

  if (assassinTargetId && nightActions.assassinTarget) {
    room.assassinVictim = assassinTargetId;
  }

  if (nightActions.policeTarget && nightActions.policeResult === undefined) {
    const target = room.players.get(nightActions.policeTarget);
    if (target) {
      const isSpy = target.role === "스파이";
      const isMafia = target.team === "mafia" && !isSpy;
      room.nightActions.policeResult = {
        targetId: nightActions.policeTarget,
        isMafia,
      };
    }
  }

  if (!mafiaKillId && !serialKillId) {
    messages.push("아무도 희생되지 않은 평화로운 밤이었습니다.");
  }

  room.nightActions = {};
  return messages;
}

export function processVote(room: GameRoom): {
  eliminated?: Player;
  isTie: boolean;
  messages: string[];
} {
  const voteCounts = new Map<string, number>();
  for (const targetId of room.votes.values()) {
    voteCounts.set(targetId, (voteCounts.get(targetId) ?? 0) + 1);
  }

  if (voteCounts.size === 0) {
    return { isTie: true, messages: ["아무도 처형되지 않았습니다."] };
  }

  let maxVotes = 0;
  let topCandidates: string[] = [];
  for (const [id, count] of voteCounts) {
    if (count > maxVotes) {
      maxVotes = count;
      topCandidates = [id];
    } else if (count === maxVotes) {
      topCandidates.push(id);
    }
  }

  if (topCandidates.length > 1) {
    return { isTie: true, messages: ["동점으로 아무도 처형되지 않았습니다."] };
  }

  const eliminatedId = topCandidates[0];
  const eliminated = room.players.get(eliminatedId);
  const messages: string[] = [];

  if (eliminated) {
    eliminated.isAlive = false;
    messages.push(`${eliminated.name}님이 처형되었습니다. (${eliminated.role})`);

    if (eliminated.role === "암살자" && room.assassinVictim) {
      const victim = room.players.get(room.assassinVictim);
      if (victim && victim.isAlive) {
        victim.isAlive = false;
        messages.push(`암살자가 처형되며 ${victim.name}님을 함께 데려갔습니다!`);
      }
    }

    room.assassinVictim = undefined;
  }

  return { eliminated, isTie: false, messages };
}

export function checkWinCondition(room: GameRoom): {
  gameOver: boolean;
  winner?: string;
  winnerTeam?: string;
} {
  const alive = Array.from(room.players.values()).filter((p) => p.isAlive);
  const aliveMafia = alive.filter((p) => p.team === "mafia");
  const aliveCitizen = alive.filter((p) => p.team === "citizen");
  const aliveNeutral = alive.filter((p) => p.team === "neutral");
  const aliveSerialKiller = alive.filter((p) => p.role === "연쇄살인마");

  if (aliveSerialKiller.length > 0 && alive.length === 1) {
    return { gameOver: true, winner: "연쇄살인마", winnerTeam: "neutral" };
  }

  if (aliveMafia.length === 0 && aliveSerialKiller.length === 0) {
    return { gameOver: true, winner: "시민팀", winnerTeam: "citizen" };
  }

  if (aliveMafia.length >= aliveCitizen.length + aliveNeutral.filter(p => p.role !== "연쇄살인마").length) {
    return { gameOver: true, winner: "마피아팀", winnerTeam: "mafia" };
  }

  if (aliveSerialKiller.length > 0 && alive.length === aliveSerialKiller.length + aliveMafia.length && aliveMafia.length === 0) {
    return { gameOver: true, winner: "연쇄살인마", winnerTeam: "neutral" };
  }

  return { gameOver: false };
}

export function getRoomPublicState(room: GameRoom, requesterId?: string) {
  const players = Array.from(room.players.values()).map((p) => ({
    id: p.id,
    name: p.name,
    isAlive: p.isAlive,
    isHost: p.isHost,
    role: room.status === "finished" ? p.role : undefined,
  }));

  const requester = requesterId ? room.players.get(requesterId) : undefined;
  const mafiaTeam =
    requester?.team === "mafia"
      ? Array.from(room.players.values())
          .filter((p) => p.team === "mafia")
          .map((p) => p.id)
      : undefined;

  return {
    roomCode: room.roomCode,
    hostId: room.hostId,
    status: room.status,
    phase: room.phase,
    round: room.round,
    mafiaCount: room.mafiaCount,
    neutralCount: room.neutralCount,
    selectedMafiaRoles: room.selectedMafiaRoles,
    selectedNeutralRoles: room.selectedNeutralRoles,
    selectedCitizenRoles: room.selectedCitizenRoles,
    players,
    log: room.log,
    lastNightResult: room.lastNightResult,
    winner: room.winner,
    mafiaTeam,
    reporterReveal: room.reporterReveal
      ? {
          reporterId: room.reporterReveal.reporterId,
          targetId: room.reporterReveal.targetId,
          role: room.reporterReveal.role,
        }
      : undefined,
  };
}

function shuffleArray<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}
