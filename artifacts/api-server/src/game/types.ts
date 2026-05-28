export type Team = "citizen" | "mafia" | "neutral";
export type RoleName =
  | "경찰"
  | "의사"
  | "시민"
  | "마피아"
  | "스파이"
  | "암살자"
  | "광대"
  | "기자"
  | "연쇄살인마";

export type Phase = "waiting" | "night" | "day" | "vote" | "result" | "finished";

export interface RoleDefinition {
  name: RoleName;
  team: Team;
  description: string;
  ability: string;
}

export const ROLE_DEFINITIONS: Record<RoleName, RoleDefinition> = {
  경찰: {
    name: "경찰",
    team: "citizen",
    description: "마을을 지키는 수사관",
    ability: "밤마다 한 명을 조사하여 마피아인지 확인할 수 있습니다.",
  },
  의사: {
    name: "의사",
    team: "citizen",
    description: "생명을 구하는 의사",
    ability: "밤마다 한 명을 보호하여 마피아의 공격으로부터 살릴 수 있습니다.",
  },
  시민: {
    name: "시민",
    team: "citizen",
    description: "평범한 마을 시민",
    ability: "특별한 능력이 없지만 낮에 투표로 마피아를 찾아냅니다.",
  },
  마피아: {
    name: "마피아",
    team: "mafia",
    description: "마을을 지배하려는 마피아 두목",
    ability: "밤마다 마피아팀과 함께 한 명을 제거할 수 있습니다.",
  },
  스파이: {
    name: "스파이",
    team: "mafia",
    description: "시민으로 위장한 스파이",
    ability: "경찰 조사 시 시민으로 나타납니다. 밤마다 마피아팀과 함께 행동합니다.",
  },
  암살자: {
    name: "암살자",
    team: "mafia",
    description: "냉혹한 암살자",
    ability: "처형당할 때 밤에 지정한 한 명을 함께 데려갑니다. 밤마다 마피아팀과 함께 행동합니다.",
  },
  광대: {
    name: "광대",
    team: "neutral",
    description: "처형당하길 원하는 광대",
    ability: "낮 투표로 처형당하면 승리합니다!",
  },
  기자: {
    name: "기자",
    team: "neutral",
    description: "진실을 밝히는 기자",
    ability: "낮에 한 번, 특정 플레이어의 직업을 공개적으로 폭로할 수 있습니다.",
  },
  연쇄살인마: {
    name: "연쇄살인마",
    team: "neutral",
    description: "혼자 활동하는 연쇄살인마",
    ability: "밤마다 독자적으로 한 명을 제거합니다. 마피아의 공격을 무효화합니다. 혼자 살아남으면 승리합니다.",
  },
};

export interface Player {
  id: string;
  name: string;
  isAlive: boolean;
  isHost: boolean;
  role?: RoleName;
  team?: Team;
}

export interface NightActions {
  mafiaTarget?: string;
  doctorTarget?: string;
  policeTarget?: string;
  policeResult?: { targetId: string; isMafia: boolean };
  serialKillerTarget?: string;
  assassinTarget?: string;
  reporterTarget?: string;
  reporterUsed?: boolean;
}

export interface GameRoom {
  roomCode: string;
  players: Map<string, Player>;
  hostId: string;
  status: "waiting" | "playing" | "finished";
  phase: Phase;
  round: number;
  mafiaCount: number;
  neutralCount: number;
  selectedMafiaRoles: RoleName[];
  selectedNeutralRoles: RoleName[];
  selectedCitizenRoles: RoleName[];
  nightActions: NightActions;
  votes: Map<string, string>;
  skipRequests: Set<string>;
  phaseTimer?: ReturnType<typeof setTimeout>;
  log: string[];
  winner?: string;
  lastNightResult?: string[];
  reporterReveal?: { reporterId: string; targetId: string; role: RoleName };
  assassinVictim?: string;
}
