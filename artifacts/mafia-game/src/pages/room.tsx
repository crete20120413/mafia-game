import { useEffect, useState, useRef } from "react";
import { useLocation, useParams } from "wouter";
import { useSocket } from "@/context/SocketContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { Copy, Users, Crown, Send, Shield, Sword, HelpCircle } from "lucide-react";

type RoleName = "경찰" | "의사" | "시민" | "보디가드" | "시장" | "탐정" | "마피아" | "스파이" | "암살자" | "폭탄마" | "독살자" | "저격수" | "광대" | "기자" | "연쇄살인마" | "배신자" | "생존자" | "저주받은자";

interface Player {
  id: string;
  name: string;
  isAlive: boolean;
  isHost: boolean;
}

interface RoomState {
  roomCode: string;
  hostId: string;
  status: string;
  phase: string;
  round: number;
  mafiaCount: number;
  neutralCount: number;
  selectedMafiaRoles: RoleName[];
  selectedNeutralRoles: RoleName[];
  selectedCitizenRoles: RoleName[];
  players: Player[];
  log: string[];
}

interface ChatMessage {
  senderId: string;
  senderName: string;
  message: string;
  timestamp: number;
}

const ROLE_DESCRIPTIONS: Record<RoleName, { team: string; ability: string; color: string }> = {
  경찰: { team: "시민팀", ability: "밤에 한 명을 조사하여 마피아 여부를 확인합니다.", color: "text-blue-400" },
  의사: { team: "시민팀", ability: "밤에 한 명을 보호하여 마피아 공격을 차단합니다.", color: "text-blue-400" },
  시민: { team: "시민팀", ability: "특별한 능력이 없습니다. 투표로 마피아를 찾아냅니다.", color: "text-blue-400" },
  마피아: { team: "마피아팀", ability: "밤에 마피아팀과 함께 한 명을 제거합니다.", color: "text-red-400" },
  스파이: { team: "마피아팀", ability: "경찰 조사 시 시민으로 위장합니다.", color: "text-red-400" },
  암살자: { team: "마피아팀", ability: "처형당할 때 한 명을 함께 데려갑니다.", color: "text-red-400" },
  광대: { team: "중립", ability: "낮 투표로 처형당하면 승리합니다!", color: "text-amber-400" },
  기자: { team: "중립", ability: "낮에 한 번 특정 플레이어의 직업을 공개합니다.", color: "text-amber-400" },
  연쇄살인마: { team: "중립", ability: "독자적으로 밤에 한 명을 제거합니다. 마피아 공격에 면역입니다.", color: "text-amber-400" },
  보디가드: { team: "시민팀", ability: "밤에 한 명을 보호합니다. 마피아가 그 사람을 공격하면 보디가드가 대신 사망합니다.", color: "text-blue-400" },
  시장: { team: "시민팀", ability: "자신의 투표가 2표로 계산됩니다. 별도 야간 행동 없음.", color: "text-blue-400" },
  탐정: { team: "시민팀", ability: "밤에 두 플레이어를 지정해 같은 팀인지 확인합니다.", color: "text-blue-400" },
  폭탄마: { team: "마피아팀", ability: "처형당할 때 무작위 생존 비마피아 1명이 함께 폭사합니다.", color: "text-red-400" },
  독살자: { team: "마피아팀", ability: "밤에 한 명에게 독을 투여합니다. 다음 날 사망하며 의사로 구할 수 없습니다.", color: "text-red-400" },
  저격수: { team: "마피아팀", ability: "낮에 1회 한정으로 타겟을 즉시 사살할 수 있습니다.", color: "text-red-400" },
  배신자: { team: "중립", ability: "마피아팀이 승리하면 함께 승리합니다. 경찰 조사 시 마피아로 나타납니다.", color: "text-amber-400" },
  생존자: { team: "중립", ability: "게임 종료 시 살아있으면 독립 승리합니다.", color: "text-amber-400" },
  저주받은자: { team: "중립", ability: "처형당하면 자신에게 투표한 플레이어 중 무작위 1명이 함께 사망합니다.", color: "text-amber-400" },
};

const MAFIA_ROLES: RoleName[] = ["마피아", "스파이", "암살자", "폭탄마", "독살자", "저격수"];
const NEUTRAL_ROLES: RoleName[] = ["광대", "기자", "연쇄살인마", "배신자", "생존자", "저주받은자"];
const CITIZEN_SPECIAL_ROLES: RoleName[] = ["경찰", "의사", "보디가드", "시장", "탐정"];

export default function Room() {
  const { roomCode } = useParams<{ roomCode: string }>();
  const [, setLocation] = useLocation();
  const { socket } = useSocket();
  const { toast } = useToast();

  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [myId, setMyId] = useState<string>("");
  const [chatInput, setChatInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [mafiaCount, setMafiaCount] = useState(1);
  const [neutralCount, setNeutralCount] = useState(0);
  const [selectedMafiaRoles, setSelectedMafiaRoles] = useState<RoleName[]>(["마피아"]);
  const [selectedNeutralRoles, setSelectedNeutralRoles] = useState<RoleName[]>([]);
  const [selectedCitizenRoles, setSelectedCitizenRoles] = useState<RoleName[]>(["경찰", "의사"]);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (!socket) return;

    const onRoomJoined = (data: { playerId: string; roomState: RoomState }) => {
      setMyId(data.playerId);
      setRoomState(data.roomState);
      setMafiaCount(data.roomState.mafiaCount);
      setNeutralCount(data.roomState.neutralCount);
      setSelectedMafiaRoles(data.roomState.selectedMafiaRoles ?? ["마피아"]);
      setSelectedNeutralRoles(data.roomState.selectedNeutralRoles ?? []);
      setSelectedCitizenRoles(data.roomState.selectedCitizenRoles ?? ["경찰", "의사"]);
    };

    const onRoomUpdate = (state: RoomState) => {
      setRoomState(state);
      setMafiaCount(state.mafiaCount);
      setNeutralCount(state.neutralCount);
      setSelectedMafiaRoles(state.selectedMafiaRoles ?? ["마피아"]);
      setSelectedNeutralRoles(state.selectedNeutralRoles ?? []);
      setSelectedCitizenRoles(state.selectedCitizenRoles ?? ["경찰", "의사"]);
    };

    const onGameStarted = (state: RoomState) => {
      setRoomState(state);
      setLocation(`/game/${roomCode}`);
    };

    const onChatMessage = (msg: ChatMessage) => {
      setMessages((prev) => [...prev, msg]);
    };

    const onError = (data: { message: string }) => {
      toast({ title: "오류", description: data.message, variant: "destructive" });
    };

    socket.on("room_joined", onRoomJoined);
    socket.on("room_update", onRoomUpdate);
    socket.on("game_started", onGameStarted);
    socket.on("chat_message", onChatMessage);
    socket.on("error", onError);

    socket.emit("request_room_state");

    return () => {
      socket.off("room_joined", onRoomJoined);
      socket.off("room_update", onRoomUpdate);
      socket.off("game_started", onGameStarted);
      socket.off("chat_message", onChatMessage);
      socket.off("error", onError);
    };
  }, [socket, roomCode, setLocation, toast]);

  const isHost = roomState?.hostId === myId;

  const handleCopyCode = () => {
    navigator.clipboard.writeText(roomCode ?? "");
    toast({ title: "복사됨", description: "방 코드가 클립보드에 복사되었습니다." });
  };

  const handleSettingsChange = (
    newMafiaCount: number,
    newNeutralCount: number,
    newMafiaRoles: RoleName[],
    newNeutralRoles: RoleName[],
    newCitizenRoles: RoleName[]
  ) => {
    socket?.emit("update_settings", {
      mafiaCount: newMafiaCount,
      neutralCount: newNeutralCount,
      selectedMafiaRoles: newMafiaRoles,
      selectedNeutralRoles: newNeutralRoles,
      selectedCitizenRoles: newCitizenRoles,
    });
  };

  const handleMafiaRoleToggle = (role: RoleName, checked: boolean) => {
    const updated = checked
      ? [...selectedMafiaRoles, role]
      : selectedMafiaRoles.filter((r) => r !== role);
    if (updated.length === 0) return;
    setSelectedMafiaRoles(updated);
    handleSettingsChange(mafiaCount, neutralCount, updated, selectedNeutralRoles, selectedCitizenRoles);
  };

  const handleNeutralRoleToggle = (role: RoleName, checked: boolean) => {
    const updated = checked
      ? [...selectedNeutralRoles, role]
      : selectedNeutralRoles.filter((r) => r !== role);
    setSelectedNeutralRoles(updated);
    handleSettingsChange(mafiaCount, neutralCount, selectedMafiaRoles, updated, selectedCitizenRoles);
  };

  const handleCitizenRoleToggle = (role: RoleName, checked: boolean) => {
    const specials: RoleName[] = ["경찰", "의사"];
    const updated = checked
      ? [...selectedCitizenRoles.filter(r => specials.includes(r)), role]
      : selectedCitizenRoles.filter((r) => r !== role);
    setSelectedCitizenRoles(updated);
    handleSettingsChange(mafiaCount, neutralCount, selectedMafiaRoles, selectedNeutralRoles, updated);
  };

  const handleMafiaCountChange = (val: number) => {
    const v = Math.max(1, Math.min(5, val));
    setMafiaCount(v);
    handleSettingsChange(v, neutralCount, selectedMafiaRoles, selectedNeutralRoles, selectedCitizenRoles);
  };

  const handleNeutralCountChange = (val: number) => {
    const v = Math.max(0, Math.min(4, val));
    setNeutralCount(v);
    handleSettingsChange(mafiaCount, v, selectedMafiaRoles, selectedNeutralRoles, selectedCitizenRoles);
  };

  const handleStartGame = () => {
    socket?.emit("start_game");
  };

  const handleSendChat = () => {
    if (!chatInput.trim()) return;
    socket?.emit("chat", { message: chatInput.trim() });
    setChatInput("");
  };

  if (!roomState) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <p className="text-slate-400 animate-pulse">방에 연결 중...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white p-4">
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Header */}
        <div className="lg:col-span-3 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">대기실</h1>
            <p className="text-slate-400 text-sm">게임이 시작되기를 기다리는 중</p>
          </div>
          <button
            onClick={handleCopyCode}
            className="flex items-center gap-2 bg-slate-800 hover:bg-slate-700 transition-colors px-4 py-2 rounded-lg border border-slate-700"
            data-testid="button-copy-room-code"
          >
            <span className="text-2xl font-mono font-bold text-red-400 tracking-widest">{roomCode}</span>
            <Copy className="w-4 h-4 text-slate-400" />
          </button>
        </div>

        {/* Players */}
        <div className="lg:col-span-1 space-y-4">
          <Card className="bg-slate-900 border-slate-800">
            <CardHeader className="pb-3">
              <CardTitle className="text-white flex items-center gap-2 text-lg">
                <Users className="w-5 h-5 text-blue-400" />
                플레이어 ({roomState.players.length}명)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {roomState.players.map((player) => (
                <div
                  key={player.id}
                  className="flex items-center gap-2 p-2 rounded-lg bg-slate-800"
                  data-testid={`player-card-${player.id}`}
                >
                  {player.isHost && <Crown className="w-4 h-4 text-amber-400 flex-shrink-0" />}
                  <span className="text-white font-medium">{player.name}</span>
                  {player.id === myId && (
                    <Badge className="ml-auto text-xs bg-blue-600 text-white border-0">나</Badge>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Role Reference */}
          <Card className="bg-slate-900 border-slate-800">
            <CardHeader className="pb-3">
              <CardTitle className="text-white flex items-center gap-2 text-lg">
                <HelpCircle className="w-5 h-5 text-slate-400" />
                직업 안내
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {(["시민팀", "마피아팀", "중립"] as const).map((team) => (
                <div key={team}>
                  <p className={`text-xs font-bold mb-1 ${team === "시민팀" ? "text-blue-400" : team === "마피아팀" ? "text-red-400" : "text-amber-400"}`}>
                    {team}
                  </p>
                  {Object.entries(ROLE_DESCRIPTIONS)
                    .filter(([, v]) => v.team === team)
                    .map(([role, { ability, color }]) => (
                      <div key={role} className="mb-1">
                        <span className={`text-xs font-semibold ${color}`}>{role}: </span>
                        <span className="text-xs text-slate-400">{ability}</span>
                      </div>
                    ))}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        {/* Settings + Chat */}
        <div className="lg:col-span-2 space-y-4">
          {isHost && (
            <Card className="bg-slate-900 border-slate-800">
              <CardHeader className="pb-3">
                <CardTitle className="text-white flex items-center gap-2 text-lg">
                  <Shield className="w-5 h-5 text-red-400" />
                  게임 설정 (방장 전용)
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid grid-cols-3 gap-4">
                  {/* Mafia Settings */}
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <Label className="text-red-400 font-semibold">마피아 수</Label>
                      <div className="flex items-center gap-1 ml-auto">
                        <Button variant="outline" size="sm" className="w-7 h-7 p-0 border-slate-700" onClick={() => handleMafiaCountChange(mafiaCount - 1)} data-testid="button-mafia-count-decrease">-</Button>
                        <span className="w-5 text-center text-white font-bold text-sm">{mafiaCount}</span>
                        <Button variant="outline" size="sm" className="w-7 h-7 p-0 border-slate-700" onClick={() => handleMafiaCountChange(mafiaCount + 1)} data-testid="button-mafia-count-increase">+</Button>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label className="text-slate-400 text-xs">직업 선택</Label>
                      {MAFIA_ROLES.map((role) => (
                        <div key={role} className="flex items-center gap-2">
                          <Checkbox
                            id={`mafia-${role}`}
                            checked={selectedMafiaRoles.includes(role)}
                            onCheckedChange={(c) => handleMafiaRoleToggle(role, c === true)}
                            className="border-red-400 data-[state=checked]:bg-red-600 data-[state=checked]:border-red-600"
                            data-testid={`checkbox-mafia-role-${role}`}
                          />
                          <label htmlFor={`mafia-${role}`} className="text-sm text-slate-300 cursor-pointer">{role}</label>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Neutral Settings */}
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <Label className="text-amber-400 font-semibold">중립 수</Label>
                      <div className="flex items-center gap-1 ml-auto">
                        <Button variant="outline" size="sm" className="w-7 h-7 p-0 border-slate-700" onClick={() => handleNeutralCountChange(neutralCount - 1)} data-testid="button-neutral-count-decrease">-</Button>
                        <span className="w-5 text-center text-white font-bold text-sm">{neutralCount}</span>
                        <Button variant="outline" size="sm" className="w-7 h-7 p-0 border-slate-700" onClick={() => handleNeutralCountChange(neutralCount + 1)} data-testid="button-neutral-count-increase">+</Button>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label className="text-slate-400 text-xs">직업 선택</Label>
                      {NEUTRAL_ROLES.map((role) => (
                        <div key={role} className="flex items-center gap-2">
                          <Checkbox
                            id={`neutral-${role}`}
                            checked={selectedNeutralRoles.includes(role)}
                            onCheckedChange={(c) => handleNeutralRoleToggle(role, c === true)}
                            className="border-amber-400 data-[state=checked]:bg-amber-600 data-[state=checked]:border-amber-600"
                            data-testid={`checkbox-neutral-role-${role}`}
                          />
                          <label htmlFor={`neutral-${role}`} className="text-sm text-slate-300 cursor-pointer">{role}</label>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Citizen Settings */}
                  <div className="space-y-3">
                    <Label className="text-blue-400 font-semibold block">시민팀 직업</Label>
                    <div className="space-y-2">
                      <Label className="text-slate-400 text-xs">특수 직업 포함</Label>
                      {CITIZEN_SPECIAL_ROLES.map((role) => (
                        <div key={role} className="flex items-center gap-2">
                          <Checkbox
                            id={`citizen-${role}`}
                            checked={selectedCitizenRoles.includes(role)}
                            onCheckedChange={(c) => handleCitizenRoleToggle(role, c === true)}
                            className="border-blue-400 data-[state=checked]:bg-blue-600 data-[state=checked]:border-blue-600"
                            data-testid={`checkbox-citizen-role-${role}`}
                          />
                          <label htmlFor={`citizen-${role}`} className="text-sm text-slate-300 cursor-pointer">{role}</label>
                        </div>
                      ))}
                      <p className="text-slate-500 text-xs mt-1">시민은 나머지를 채웁니다</p>
                    </div>
                  </div>
                </div>

                <Button
                  className="w-full bg-red-600 hover:bg-red-700 text-white font-bold py-3 text-lg"
                  onClick={handleStartGame}
                  disabled={roomState.players.length < 4}
                  data-testid="button-start-game"
                >
                  <Sword className="w-5 h-5 mr-2" />
                  게임 시작 {roomState.players.length < 4 && `(최소 4명 필요 — 현재 ${roomState.players.length}명)`}
                </Button>
              </CardContent>
            </Card>
          )}

          {/* Chat */}
          <Card className="bg-slate-900 border-slate-800">
            <CardHeader className="pb-3">
              <CardTitle className="text-white text-lg">채팅</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <ScrollArea className="h-48 pr-2">
                <div className="space-y-2">
                  {messages.map((msg, i) => (
                    <div key={i} className="text-sm">
                      <span className="font-semibold text-blue-300">{msg.senderName}: </span>
                      <span className="text-slate-300">{msg.message}</span>
                    </div>
                  ))}
                  <div ref={chatEndRef} />
                </div>
              </ScrollArea>
              <div className="flex gap-2">
                <Input
                  placeholder="메시지 입력..."
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleSendChat()}
                  className="bg-slate-950 border-slate-700 text-white placeholder:text-slate-600"
                  data-testid="input-chat"
                />
                <Button
                  size="sm"
                  onClick={handleSendChat}
                  className="bg-blue-600 hover:bg-blue-700"
                  data-testid="button-send-chat"
                >
                  <Send className="w-4 h-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
