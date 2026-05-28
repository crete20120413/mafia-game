import { GameRoom, Player, RoleName, ROLE_DEFINITIONS } from "./types.js";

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
    sniperUsed: false,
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
  room.sniperUsed = false;
  room.poisonedPlayerId = undefined;
  room.assassinVictim = undefined;
  room.reporterReveal = undefined;
  room.skipRequests = new Set();
  room.winner = undefined;
  assignRoles(room);
}

export function resetRoomToLobby(room: GameRoom): void {
  room.status = "waiting";
  room.phase = "waiting";
  room.round = 0;
  room.nightActions = {};
  room.votes = new Map();
  room.log = [];
  room.lastNightResult = [];
  room.sniperUsed = false;
  room.poisonedPlayerId = undefined;
  room.assassinVictim = undefined;
  room.reporterReveal = undefined;
  room.skipRequests = new Set();
  room.winner = undefined;
  room.players.forEach((p) => {
    p.isAlive = true;
    p.role = undefined;
    p.team = undefined;
  });
}

export function processNightActions(room: GameRoom): string[] {
  const messages: string[] = [];
  const { nightActions } = room;

  // Kill previously poisoned player (독살자 from last round)
  if (room.poisonedPlayerId) {
    const poisoned = room.players.get(room.poisonedPlayerId);
    if (poisoned && poisoned.isAlive) {
      poisoned.isAlive = false;
      messages.push(`${poisoned.name}님이 독살자의 독에 의해 쓰러졌습니다.`);
    }
    room.poisonedPlayerId = undefined;
  }

  let mafiaKillId = nightActions.mafiaTarget;
  const doctorSaveId = nightActions.doctorTarget;
  const serialKillId = nightActions.serialKillerTarget;
  const assassinTargetId = nightActions.assassinTarget;
  const bodyguardTargetId = nightActions.bodyguardTarget;
  const poisonTargetId = nightActions.poisonTarget;
  const detectiveT1 = nightActions.detectiveTarget1;
  const detectiveT2 = nightActions.detectiveTarget2;

  const serialKiller = Array.from(room.players.values()).find(
    (p) => p.role === "연쇄살인마" && p.isAlive
  );

  // Serial killer action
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

  // Mafia kill with bodyguard / doctor protection
  if (mafiaKillId) {
    const target = room.players.get(mafiaKillId);
    if (target && target.isAlive) {
      if (bodyguardTargetId === mafiaKillId) {
        const bodyguard = Array.from(room.players.values()).find(
          (p) => p.role === "보디가드" && p.isAlive
        );
        if (bodyguard) {
          bodyguard.isAlive = false;
          messages.push(`보디가드가 ${target.name}님을 지키다 사망했습니다!`);
        } else {
          // Bodyguard already dead, fall through to doctor/regular check
          if (doctorSaveId === mafiaKillId) {
            messages.push(`의사가 ${target.name}님을 살렸습니다!`);
          } else {
            target.isAlive = false;
            messages.push(`${target.name}님이 마피아에게 희생되었습니다.`);
          }
        }
      } else if (doctorSaveId === mafiaKillId) {
        messages.push(`의사가 ${target.name}님을 살렸습니다!`);
      } else {
        target.isAlive = false;
        messages.push(`${target.name}님이 마피아에게 희생되었습니다.`);
      }
    }
  }

  // Mark poison for next morning
  if (poisonTargetId) {
    room.poisonedPlayerId = poisonTargetId;
  }

  // Track assassin's victim for when they're executed
  if (assassinTargetId) {
    room.assassinVictim = assassinTargetId;
  }

  // Police investigation
  if (nightActions.policeTarget) {
    const target = room.players.get(nightActions.policeTarget);
    if (target) {
      const isSpy = target.role === "스파이";
      const isTraitor = target.role === "배신자";
      const isMafia = (target.team === "mafia" && !isSpy) || isTraitor;
      nightActions.policeResult = {
        targetId: nightActions.policeTarget,
        isMafia,
      };
    }
  }

  // Detective investigation
  if (detectiveT1 && detectiveT2) {
    const t1 = room.players.get(detectiveT1);
    const t2 = room.players.get(detectiveT2);
    if (t1 && t2) {
      nightActions.detectiveResult = {
        target1Id: detectiveT1,
        target2Id: detectiveT2,
        sameTeam: t1.team === t2.team,
      };
    }
  }

  if (!mafiaKillId && !serialKillId && !poisonTargetId) {
    messages.push("아무도 희생되지 않은 평화로운 밤이었습니다.");
  }

  return messages;
}

export function processVote(room: GameRoom): {
  eliminated?: Player;
  isTie: boolean;
  messages: string[];
  extraDeaths: Player[];
} {
  // Count votes with 시장 getting 2 votes
  const voteCounts = new Map<string, number>();
  for (const [voterId, targetId] of room.votes) {
    const voter = room.players.get(voterId);
    const weight = voter?.role === "시장" ? 2 : 1;
    voteCounts.set(targetId, (voteCounts.get(targetId) ?? 0) + weight);
  }

  if (voteCounts.size === 0) {
    return { isTie: true, messages: ["아무도 처형되지 않았습니다."], extraDeaths: [] };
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
    return { isTie: true, messages: ["동점으로 아무도 처형되지 않았습니다."], extraDeaths: [] };
  }

  const eliminatedId = topCandidates[0];
  const eliminated = room.players.get(eliminatedId);
  const messages: string[] = [];
  const extraDeaths: Player[] = [];

  if (eliminated) {
    eliminated.isAlive = false;
    messages.push(`${eliminated.name}님이 처형되었습니다. (${eliminated.role})`);

    // 암살자: drags a target along
    if (eliminated.role === "암살자" && room.assassinVictim) {
      const victim = room.players.get(room.assassinVictim);
      if (victim && victim.isAlive) {
        victim.isAlive = false;
        messages.push(`암살자가 처형되며 ${victim.name}님을 함께 데려갔습니다!`);
        extraDeaths.push(victim);
      }
    }

    // 폭탄마: kills a random non-mafia player on execution
    if (eliminated.role === "폭탄마") {
      const candidates = Array.from(room.players.values()).filter(
        (p) => p.isAlive && p.team !== "mafia"
      );
      if (candidates.length > 0) {
        const victim = candidates[Math.floor(Math.random() * candidates.length)];
        victim.isAlive = false;
        messages.push(`폭탄마가 처형되며 ${victim.name}님도 함께 폭사했습니다!`);
        extraDeaths.push(victim);
      }
    }

    // 저주받은자: kills a random voter on execution
    if (eliminated.role === "저주받은자") {
      const voters = Array.from(room.votes.entries())
        .filter(([, targetId]) => targetId === eliminatedId)
        .map(([voterId]) => room.players.get(voterId))
        .filter((p): p is Player => !!p && p.isAlive);
      if (voters.length > 0) {
        const cursedVictim = voters[Math.floor(Math.random() * voters.length)];
        cursedVictim.isAlive = false;
        messages.push(`저주받은자의 저주로 ${cursedVictim.name}님이 함께 사망했습니다!`);
        extraDeaths.push(cursedVictim);
      }
    }

    room.assassinVictim = undefined;
  }

  return { eliminated, isTie: false, messages, extraDeaths };
}

export function checkWinCondition(room: GameRoom): {
  gameOver: boolean;
  winner?: string;
  winnerTeam?: string;
} {
  const alive = Array.from(room.players.values()).filter((p) => p.isAlive);
  const aliveMafia = alive.filter((p) => p.team === "mafia");
  const aliveCitizen = alive.filter((p) => p.team === "citizen");
  const aliveSerialKiller = alive.filter((p) => p.role === "연쇄살인마");

  // Exclude roles that fight on the mafia's side from citizen-counting
  const aliveNeutralAgainstMafia = alive.filter(
    (p) => p.team === "neutral" && p.role !== "연쇄살인마" && p.role !== "배신자"
  );

  // Serial killer solo win
  if (aliveSerialKiller.length > 0 && alive.length === aliveSerialKiller.length) {
    return { gameOver: true, winner: "연쇄살인마", winnerTeam: "neutral" };
  }

  // Citizens win when no mafia and no serial killer remain
  if (aliveMafia.length === 0 && aliveSerialKiller.length === 0) {
    return { gameOver: true, winner: "시민팀", winnerTeam: "citizen" };
  }

  // Mafia wins when they equal or outnumber the opposing side
  const opposing = aliveCitizen.length + aliveNeutralAgainstMafia.length;
  if (aliveMafia.length >= opposing && opposing >= 0) {
    if (aliveMafia.length > 0) {
      return { gameOver: true, winner: "마피아팀", winnerTeam: "mafia" };
    }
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
    sniperUsed: room.sniperUsed,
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
