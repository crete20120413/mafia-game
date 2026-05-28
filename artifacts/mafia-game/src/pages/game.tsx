import { useEffect, useState, useRef, useCallback } from "react";
import { useLocation, useParams } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { useSocket } from "@/context/SocketContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { Skull, Moon, Sun, Vote, Send, Eye, Megaphone, Ghost } from "lucide-react";

type RoleName = "경찰" | "의사" | "시민" | "보디가드" | "시장" | "탐정" | "마피아" | "스파이" | "암살자" | "폭탄마" | "독살자" | "저격수" | "광대" | "기자" | "연쇄살인마" | "배신자" | "생존자" | "저주받은자";
type Phase = "waiting" | "night" | "day" | "vote" | "result" | "finished";
type Team = "citizen" | "mafia" | "neutral";

interface Player {
  id: string;
  name: string;
  isAlive: boolean;
  isHost: boolean;
  role?: RoleName;
}

interface RoomState {
  roomCode: string;
  hostId: string;
  status: string;
  phase: Phase;
  round: number;
  players: Player[];
  log: string[];
  lastNightResult?: string[];
  winner?: string;
  mafiaTeam?: string[];
  reporterReveal?: { reporterId: string; targetId: string; role: RoleName };
  sniperUsed?: boolean;
}

interface ChatMessage {
  senderId: string;
  senderName: string;
  message: string;
  timestamp: number;
  isMafiaChat?: boolean;
  isDead?: boolean;
}

interface RoleInfo {
  role: RoleName;
  team: Team;
  description: string;
  ability: string;
  mafiaTeam?: { id: string; name: string; role: RoleName }[];
}

interface GameOverData {
  winner: string;
  winnerTeam: string;
  allRoles: { id: string; name: string; role: RoleName; team: Team; isAlive: boolean }[];
  bonusWinners?: { id: string; name: string; role: string }[];
}

interface SpectatorRole {
  role: RoleName;
  team: Team;
}

const TEAM_COLORS: Record<Team, string> = {
  citizen: "from-blue-900 to-blue-700",
  mafia: "from-red-950 to-red-800",
  neutral: "from-amber-900 to-amber-700",
};

const TEAM_BADGE_COLORS: Record<Team, string> = {
  citizen: "bg-blue-600",
  mafia: "bg-red-700",
  neutral: "bg-amber-600",
};

const TEAM_TEXT: Record<Team, string> = {
  citizen: "시민팀",
  mafia: "마피아팀",
  neutral: "중립",
};

const ROLE_BADGE_COLORS: Record<Team, string> = {
  citizen: "bg-blue-900 text-blue-300",
  mafia: "bg-red-900 text-red-300",
  neutral: "bg-amber-900 text-amber-300",
};

const PHASE_INFO: Record<string, { label: string; icon: React.ReactNode; color: string }> = {
  night: { label: "밤", icon: <Moon className="w-5 h-5" />, color: "text-indigo-400" },
  day: { label: "낮 — 회의", icon: <Sun className="w-5 h-5" />, color: "text-yellow-400" },
  vote: { label: "투표", icon: <Vote className="w-5 h-5" />, color: "text-orange-400" },
  finished: { label: "게임 종료", icon: <Skull className="w-5 h-5" />, color: "text-slate-400" },
};

const NIGHT_ACTION_ROLES: RoleName[] = ["마피아", "스파이", "암살자", "의사", "경찰", "연쇄살인마", "폭탄마", "저격수", "독살자", "보디가드"];

const ROLE_ICONS: Record<RoleName, string> = {
  경찰: "🔍",
  의사: "🏥",
  시민: "👤",
  보디가드: "🛡️",
  시장: "🏛️",
  탐정: "🧐",
  마피아: "💀",
  스파이: "🕵",
  암살자: "🔪",
  폭탄마: "💣",
  독살자: "☠️",
  저격수: "🎯",
  광대: "🎭",
  기자: "📰",
  연쇄살인마: "⚡",
  배신자: "🤫",
  생존자: "🌿",
  저주받은자: "🔮",
};

export default function Game() {
  const { roomCode } = useParams<{ roomCode: string }>();
  const [, setLocation] = useLocation();
  const { socket } = useSocket();
  const { toast } = useToast();

  const [myId, setMyId] = useState("");
  const [myRole, setMyRole] = useState<RoleInfo | null>(null);
  const [showRoleReveal, setShowRoleReveal] = useState(false);
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [phase, setPhase] = useState<Phase>("waiting");
  const [round, setRound] = useState(1);
  const [timeLeft, setTimeLeft] = useState(0);
  const [selectedTarget, setSelectedTarget] = useState<string | null>(null);
  const [actionSubmitted, setActionSubmitted] = useState(false);
  const [votes, setVotes] = useState<Record<string, string>>({});
  const [myVote, setMyVote] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [nightResults, setNightResults] = useState<string[]>([]);
  const [gameOver, setGameOver] = useState<GameOverData | null>(null);
  const [reporterUsed, setReporterUsed] = useState(false);
  const [showReporterPicker, setShowReporterPicker] = useState(false);
  const [phaseMessages, setPhaseMessages] = useState<string[]>([]);
  const [spectatorRoles, setSpectatorRoles] = useState<Record<string, SpectatorRole>>({});
  const [skipCount, setSkipCount] = useState(0);
  const [skipTotal, setSkipTotal] = useState(0);
  const [mySkipRequested, setMySkipRequested] = useState(false);
  const [voteCompleteCountdown, setVoteCompleteCountdown] = useState<number | null>(null);
  const voteCountdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [detectiveT1, setDetectiveT1] = useState<string | null>(null);
  const [detectiveT2, setDetectiveT2] = useState<string | null>(null);
  const [detectiveSubmitted, setDetectiveSubmitted] = useState(false);
  const [showSniperPicker, setShowSniperPicker] = useState(false);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const startTimer = useCallback((duration: number) => {
    if (timerRef.current) clearInterval(timerRef.current);
    const end = Date.now() + duration;
    setTimeLeft(Math.ceil(duration / 1000));
    timerRef.current = setInterval(() => {
      const remaining = Math.ceil((end - Date.now()) / 1000);
      if (remaining <= 0) {
        setTimeLeft(0);
        if (timerRef.current) clearInterval(timerRef.current);
      } else {
        setTimeLeft(remaining);
      }
    }, 500);
  }, []);

  useEffect(() => () => { if (timerRef.current) clearInterval(timerRef.current); }, []);

  useEffect(() => {
    if (!socket) return;

    socket.emit("request_room_state");

    const onRoomJoined = (data: { playerId: string; roomState: RoomState }) => {
      setMyId(data.playerId);
      setRoomState(data.roomState);
      setPhase(data.roomState.phase);
      setRound(data.roomState.round);
    };

    const onRoleAssigned = (data: RoleInfo) => {
      setMyRole(data);
      setShowRoleReveal(true);
      setActionSubmitted(false);
    };

    const onSkipStatus = (data: { count: number; total: number }) => {
      setSkipCount(data.count);
      setSkipTotal(data.total);
    };

    const onVoteComplete = (data: { countdown: number }) => {
      setVoteCompleteCountdown(data.countdown);
      if (voteCountdownRef.current) clearInterval(voteCountdownRef.current);
      voteCountdownRef.current = setInterval(() => {
        setVoteCompleteCountdown(prev => {
          if (prev === null || prev <= 1) {
            if (voteCountdownRef.current) clearInterval(voteCountdownRef.current);
            return null;
          }
          return prev - 1;
        });
      }, 1000);
    };

    const onPhaseChange = (data: { phase: Phase; round: number; duration: number; roomState: RoomState }) => {
      setPhase(data.phase);
      setRound(data.round);
      setRoomState(data.roomState);
      setSelectedTarget(null);
      setActionSubmitted(false);
      setMyVote(null);
      setPhaseMessages([]);
      setSkipCount(0);
      setSkipTotal(0);
      setMySkipRequested(false);
      setVoteCompleteCountdown(null);
      if (voteCountdownRef.current) clearInterval(voteCountdownRef.current);
      setDetectiveT1(null);
      setDetectiveT2(null);
      setDetectiveSubmitted(false);
      setShowSniperPicker(false);
      startTimer(data.duration);

      if (data.phase === "night") {
        setNightResults([]);
        setMessages(prev => [...prev, {
          senderId: "system",
          senderName: "시스템",
          message: `── ${data.round}라운드 밤이 시작되었습니다 ──`,
          timestamp: Date.now(),
        }]);
      } else if (data.phase === "day") {
        setMessages(prev => [...prev, {
          senderId: "system",
          senderName: "시스템",
          message: `── ${data.round}라운드 낮 회의가 시작되었습니다. 자유롭게 토론하세요! ──`,
          timestamp: Date.now(),
        }]);
      } else if (data.phase === "vote") {
        setMessages(prev => [...prev, {
          senderId: "system",
          senderName: "시스템",
          message: "── 투표 시간입니다. 처형할 플레이어를 선택하세요 ──",
          timestamp: Date.now(),
        }]);
      }
    };

    const onNightResult = (data: { messages: string[]; roomState: RoomState }) => {
      setNightResults(data.messages);
      setRoomState(data.roomState);
    };

    const onVoteUpdate = (data: { votes: Record<string, string> }) => {
      setVotes(data.votes);
    };

    const onVoteResult = (data: { messages: string[]; isTie: boolean; eliminated: { id: string; name: string; role: RoleName } | null; roomState: RoomState }) => {
      setPhaseMessages(data.messages);
      setRoomState(data.roomState);
    };

    const onPoliceResult = (data: { targetName: string; isMafia: boolean }) => {
      toast({
        title: "조사 결과",
        description: `${data.targetName}님은 ${data.isMafia ? "마피아입니다!" : "마피아가 아닙니다."}`,
        variant: data.isMafia ? "destructive" : "default",
      });
    };

    const onDetectiveResult = (data: { target1Name: string; target2Name: string; sameTeam: boolean }) => {
      toast({
        title: "탐정 조사 결과",
        description: `${data.target1Name}과(와) ${data.target2Name}은(는) ${data.sameTeam ? "같은 팀입니다! 🎯" : "다른 팀입니다 ❌"}`,
        duration: 8000,
      });
    };

    const onReporterRevealed = (data: { reporterName: string; targetName: string; role: RoleName; team: Team }) => {
      const teamStr = TEAM_TEXT[data.team] ?? data.team;
      setMessages(prev => [...prev, {
        senderId: "system",
        senderName: "기자 특종",
        message: `${data.reporterName}(기자)이 폭로: ${data.targetName}님의 직업은 [${data.role}] (${teamStr})입니다!`,
        timestamp: Date.now(),
      }]);
    };

    const onActionConfirmed = (data: { message: string }) => {
      setActionSubmitted(true);
      toast({ title: "완료", description: data.message });
    };

    const onGameOver = (data: GameOverData) => {
      setGameOver(data);
      setPhase("finished");
      setRoomState(prev => prev ? { ...prev, phase: "finished", winner: data.winner } : prev);
      if (timerRef.current) clearInterval(timerRef.current);
    };

    const onChatMessage = (msg: ChatMessage) => {
      setMessages(prev => [...prev, msg]);
    };

    const onRoomUpdate = (state: RoomState) => {
      setRoomState(state);
    };

    const onSpectatorRoles = (data: { allRoles: { id: string; name: string; role: RoleName; team: Team; isAlive: boolean }[] }) => {
      const map: Record<string, SpectatorRole> = {};
      data.allRoles.forEach(p => {
        map[p.id] = { role: p.role, team: p.team };
      });
      setSpectatorRoles(map);
    };

    socket.on("room_joined", onRoomJoined);
    socket.on("role_assigned", onRoleAssigned);
    socket.on("phase_change", onPhaseChange);
    socket.on("night_result", onNightResult);
    socket.on("vote_update", onVoteUpdate);
    socket.on("vote_result", onVoteResult);
    socket.on("police_result", onPoliceResult);
    socket.on("detective_result", onDetectiveResult);
    socket.on("reporter_revealed", onReporterRevealed);
    socket.on("action_confirmed", onActionConfirmed);
    socket.on("game_over", onGameOver);
    socket.on("chat_message", onChatMessage);
    socket.on("room_update", onRoomUpdate);
    socket.on("spectator_roles", onSpectatorRoles);
    socket.on("skip_status", onSkipStatus);
    socket.on("vote_complete", onVoteComplete);

    const onRoomReset = (data: { roomState: RoomState }) => {
      setLocation(`/room/${roomCode}`);
    };

    socket.on("room_reset", onRoomReset);

    return () => {
      socket.off("room_joined", onRoomJoined);
      socket.off("role_assigned", onRoleAssigned);
      socket.off("phase_change", onPhaseChange);
      socket.off("night_result", onNightResult);
      socket.off("vote_update", onVoteUpdate);
      socket.off("vote_result", onVoteResult);
      socket.off("police_result", onPoliceResult);
      socket.off("detective_result", onDetectiveResult);
      socket.off("reporter_revealed", onReporterRevealed);
      socket.off("action_confirmed", onActionConfirmed);
      socket.off("game_over", onGameOver);
      socket.off("chat_message", onChatMessage);
      socket.off("room_update", onRoomUpdate);
      socket.off("spectator_roles", onSpectatorRoles);
      socket.off("skip_status", onSkipStatus);
      socket.off("vote_complete", onVoteComplete);
      socket.off("room_reset", onRoomReset);
    };
  }, [socket, startTimer, toast]);

  const myPlayer = roomState?.players.find(p => p.id === myId);
  const isAlive = myPlayer?.isAlive ?? true;
  const isSpectator = !isAlive && phase !== "finished" && phase !== "waiting";

  const handleNightAction = (targetId: string) => {
    setSelectedTarget(targetId);
    socket?.emit("night_action", { targetId });
    setActionSubmitted(true);
    toast({ title: "행동 제출됨", description: "밤 행동이 제출되었습니다." });
  };

  const handleVote = (targetId: string) => {
    const newVote = myVote === targetId ? null : targetId;
    setMyVote(newVote);
    socket?.emit("vote", { targetId: newVote });
  };

  const handleReporterReveal = (targetId: string) => {
    socket?.emit("reporter_reveal", { targetId });
    setReporterUsed(true);
    setShowReporterPicker(false);
  };

  const handleSendChat = () => {
    if (!chatInput.trim()) return;
    socket?.emit("chat", { message: chatInput.trim() });
    setChatInput("");
  };

  const handlePlayAgain = () => {
    const isHost = roomState?.players?.find(p => p.id === myId)?.isHost ?? false;
    if (isHost) {
      socket?.emit("reset_room");
    }
    setLocation(`/room/${roomCode}`);
  };

  const alivePlayers = roomState?.players.filter(p => p.isAlive && p.id !== myId) ?? [];
  const allAlivePlayers = roomState?.players.filter(p => p.isAlive) ?? [];

  const canAct = isAlive && phase === "night" && !actionSubmitted && myRole && NIGHT_ACTION_ROLES.includes(myRole.role);
  const canVote = isAlive && phase === "vote";
  const canChat = !isAlive || phase === "day" || phase === "vote" || (phase === "night" && myRole?.team === "mafia");

  const phaseDisplay = PHASE_INFO[phase] ?? PHASE_INFO.night;

  const voteCounts: Record<string, number> = {};
  for (const vid of Object.values(votes)) {
    voteCounts[vid] = (voteCounts[vid] ?? 0) + 1;
  }

  const chatPanelTitle = () => {
    if (isSpectator) return { label: "관전자 채팅", color: "text-slate-400", badge: null };
    if (phase === "night" && myRole?.team === "mafia") return { label: "마피아 채널", color: "text-red-400", badge: <Badge className="bg-red-900 text-red-300 border-0 text-xs ml-1">비밀</Badge> };
    if (phase === "day") return { label: "낮 회의 채팅", color: "text-yellow-300", badge: <Badge className="bg-yellow-900 text-yellow-300 border-0 text-xs ml-1">토론 중</Badge> };
    if (phase === "vote") return { label: "최후 변론", color: "text-orange-300", badge: <Badge className="bg-orange-900 text-orange-300 border-0 text-xs ml-1">투표 중</Badge> };
    return { label: "마을 채팅", color: "text-white", badge: null };
  };

  const chatInfo = chatPanelTitle();

  if (!roomState) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <p className="text-slate-400 animate-pulse">게임 로딩 중...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white">
      {/* Role Reveal Overlay */}
      <AnimatePresence>
        {showRoleReveal && myRole && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm"
            onClick={() => setShowRoleReveal(false)}
          >
            <motion.div
              initial={{ scale: 0.5, rotateY: 90, opacity: 0 }}
              animate={{ scale: 1, rotateY: 0, opacity: 1 }}
              exit={{ scale: 0.5, opacity: 0 }}
              transition={{ type: "spring", stiffness: 200, damping: 20 }}
              className={`relative w-80 h-[450px] rounded-2xl bg-gradient-to-b ${TEAM_COLORS[myRole.team]} border border-white/20 shadow-2xl flex flex-col items-center justify-center p-8 cursor-pointer`}
              data-testid="role-reveal-card"
            >
              <div className="absolute top-4 left-0 right-0 text-center">
                <Badge className={`${TEAM_BADGE_COLORS[myRole.team]} text-white text-xs`}>
                  {TEAM_TEXT[myRole.team]}
                </Badge>
              </div>
              <div className="text-6xl font-black text-white mb-4">
                {ROLE_ICONS[myRole.role] ?? "👤"}
              </div>
              <h2 className="text-4xl font-extrabold text-white mb-3">{myRole.role}</h2>
              <p className="text-white/70 text-sm text-center mb-4">{myRole.description}</p>
              <div className="bg-black/30 rounded-lg p-3 w-full">
                <p className="text-white/90 text-xs text-center leading-relaxed">{myRole.ability}</p>
              </div>

              {myRole.mafiaTeam && myRole.mafiaTeam.length > 1 && (
                <div className="mt-4 bg-black/30 rounded-lg p-3 w-full">
                  <p className="text-red-300 text-xs font-bold mb-1">마피아 팀원:</p>
                  {myRole.mafiaTeam.filter(m => m.id !== myId).map(m => (
                    <p key={m.id} className="text-white text-xs">{m.name} ({m.role})</p>
                  ))}
                </div>
              )}

              <p className="absolute bottom-4 text-white/40 text-xs">클릭하여 닫기</p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Game Over Screen */}
      <AnimatePresence>
        {gameOver && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="fixed inset-0 z-40 flex items-center justify-center bg-black/90 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.2, type: "spring" }}
              className="bg-slate-900 border border-slate-700 rounded-2xl p-8 w-full max-w-lg shadow-2xl"
            >
              <div className="text-center mb-6">
                <h2 className="text-4xl font-black text-white mb-2">게임 종료</h2>
                <div className={`text-2xl font-bold ${gameOver.winnerTeam === "mafia" ? "text-red-400" : gameOver.winnerTeam === "citizen" ? "text-blue-400" : "text-amber-400"}`}>
                  {gameOver.winner} 승리!
                </div>
                {gameOver.bonusWinners && gameOver.bonusWinners.length > 0 && (
                  <div className="mt-2 text-sm text-amber-300 space-y-0.5">
                    {gameOver.bonusWinners.map(bw => (
                      <div key={bw.id}>{ROLE_ICONS[bw.role as RoleName] ?? "⭐"} {bw.name}({bw.role}) 추가 승리!</div>
                    ))}
                  </div>
                )}
              </div>
              <div className="space-y-2 mb-6 max-h-64 overflow-y-auto">
                {gameOver.allRoles.map(p => (
                  <div key={p.id} className={`flex items-center justify-between p-2 rounded-lg ${p.isAlive ? "bg-slate-800" : "bg-slate-900 opacity-60"}`}>
                    <div className="flex items-center gap-2">
                      {!p.isAlive && <Skull className="w-4 h-4 text-slate-500" />}
                      <span className={`font-medium ${p.isAlive ? "text-white" : "text-slate-500"}`}>{p.name}</span>
                    </div>
                    <Badge className={`${p.team === "mafia" ? "bg-red-700" : p.team === "citizen" ? "bg-blue-700" : "bg-amber-700"} text-white border-0`}>
                      {p.role}
                    </Badge>
                  </div>
                ))}
              </div>
              <Button
                className="w-full bg-red-600 hover:bg-red-700"
                onClick={handlePlayAgain}
                data-testid="button-play-again"
              >
                처음으로 돌아가기
              </Button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="max-w-6xl mx-auto p-4 grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Header */}
        <div className="lg:col-span-3 flex items-center justify-between bg-slate-900 rounded-xl p-4 border border-slate-800">
          <div className="flex items-center gap-3">
            <span className={`flex items-center gap-1 font-bold ${phaseDisplay.color}`}>
              {phaseDisplay.icon}
              {phaseDisplay.label}
            </span>
            <span className="text-slate-500">|</span>
            <span className="text-slate-400 text-sm">{round}라운드</span>
          </div>

          {timeLeft > 0 && (
            <div className={`text-2xl font-mono font-bold ${timeLeft <= 10 ? "text-red-400 animate-pulse" : "text-white"}`}>
              {timeLeft}s
            </div>
          )}

          <div className="flex items-center gap-2">
            {isSpectator && (
              <div className="flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-700 border border-slate-500 text-sm text-slate-300">
                <Ghost className="w-3 h-3 text-slate-400" />
                관전 중
              </div>
            )}
            {myRole && (
              <button
                onClick={() => setShowRoleReveal(true)}
                className="flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-800 text-sm text-slate-300 hover:bg-slate-700 transition-colors"
                data-testid="button-show-role"
              >
                <Eye className="w-3 h-3" />
                {myRole.role}
              </button>
            )}
          </div>
        </div>

        {/* Players Panel */}
        <div className="lg:col-span-1 space-y-4">
          {/* Spectator notice */}
          {isSpectator && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <Card className="bg-slate-800 border-slate-600">
                <CardContent className="pt-4 pb-3">
                  <div className="flex items-center gap-2 mb-2">
                    <Ghost className="w-4 h-4 text-slate-400" />
                    <span className="text-slate-300 text-sm font-semibold">관전자 모드</span>
                  </div>
                  <p className="text-slate-400 text-xs leading-relaxed">
                    사망하여 모든 플레이어의 직업이 보입니다. 채팅으로 소통할 수 있습니다.
                  </p>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* Night results */}
          <AnimatePresence>
            {nightResults.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <Card className="bg-indigo-950 border-indigo-800">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-indigo-200 text-sm flex items-center gap-2">
                      <Moon className="w-4 h-4" /> 밤 결과
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {nightResults.map((msg, i) => (
                      <p key={i} className="text-indigo-100 text-sm">{msg}</p>
                    ))}
                  </CardContent>
                </Card>
              </motion.div>
            )}
          </AnimatePresence>

          {phaseMessages.length > 0 && (
            <Card className="bg-orange-950 border-orange-800">
              <CardContent className="pt-4">
                {phaseMessages.map((msg, i) => (
                  <p key={i} className="text-orange-100 text-sm">{msg}</p>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Player List */}
          <Card className="bg-slate-900 border-slate-800">
            <CardHeader className="pb-3">
              <CardTitle className="text-white text-base">플레이어</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {roomState.players.map(player => {
                const voteCount = voteCounts[player.id] ?? 0;
                const isMafiaTeammate = myRole?.mafiaTeam?.some(m => m.id === player.id);
                const isFinished = phase === "finished";
                const spectatorInfo = isSpectator ? spectatorRoles[player.id] : undefined;

                return (
                  <motion.div
                    key={player.id}
                    layout
                    className={`flex items-center justify-between p-2 rounded-lg transition-colors ${
                      !player.isAlive
                        ? "bg-slate-900 opacity-50"
                        : canVote && player.isAlive && player.id !== myId
                        ? "bg-slate-800 cursor-pointer hover:bg-slate-700"
                        : "bg-slate-800"
                    } ${myVote === player.id ? "ring-2 ring-orange-500" : ""}`}
                    onClick={() => canVote && player.isAlive && player.id !== myId && handleVote(player.id)}
                    data-testid={`player-item-${player.id}`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {!player.isAlive && <Skull className="w-3 h-3 text-slate-600 flex-shrink-0" />}
                      <span className={`text-sm font-medium truncate ${player.isAlive ? "text-white" : "text-slate-600 line-through"}`}>
                        {player.name}
                      </span>
                      {player.id === myId && <span className="text-xs text-blue-400 flex-shrink-0">(나)</span>}
                      {isMafiaTeammate && !isSpectator && <span className="text-xs text-red-400 flex-shrink-0">(마피아)</span>}
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      {spectatorInfo && (
                        <Badge className={`text-xs border-0 ${ROLE_BADGE_COLORS[spectatorInfo.team]}`}>
                          {spectatorInfo.role}
                        </Badge>
                      )}
                      {isFinished && player.role && !spectatorInfo && (
                        <Badge className="text-xs bg-slate-700 text-slate-300 border-0">{player.role}</Badge>
                      )}
                      {phase === "vote" && player.isAlive && voteCount > 0 && (
                        <Badge className="bg-orange-700 text-white border-0 text-xs">{voteCount}표</Badge>
                      )}
                    </div>
                  </motion.div>
                );
              })}
            </CardContent>
          </Card>

          {/* Night Action Panel */}
          <AnimatePresence>
            {phase === "night" && isAlive && myRole && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <Card className="bg-slate-900 border-slate-700">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-indigo-300 text-sm flex items-center gap-2">
                      <Moon className="w-4 h-4" />
                      {NIGHT_ACTION_ROLES.includes(myRole.role) ? "밤 행동" : "대기 중"}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {!NIGHT_ACTION_ROLES.includes(myRole.role) ? (
                      <p className="text-slate-400 text-xs">마피아를 조심하세요. 낮에 투표로 밝혀내세요!</p>
                    ) : myRole.role === "탐정" ? (
                      detectiveSubmitted ? (
                        <p className="text-green-400 text-sm">조사가 제출되었습니다.</p>
                      ) : (
                        <div className="space-y-2">
                          <p className="text-slate-300 text-xs mb-1">두 플레이어가 같은 팀인지 확인합니다. 각각 선택하세요:</p>
                          <p className="text-indigo-300 text-xs">첫 번째: {detectiveT1 ? alivePlayers.find(p => p.id === detectiveT1)?.name ?? "?" : "미선택"}</p>
                          <p className="text-indigo-300 text-xs">두 번째: {detectiveT2 ? alivePlayers.find(p => p.id === detectiveT2)?.name ?? "?" : "미선택"}</p>
                          {alivePlayers.filter(p => p.id !== myId).map(player => (
                            <Button
                              key={player.id}
                              variant="outline"
                              size="sm"
                              className={`w-full border-slate-700 text-white hover:bg-slate-700 justify-start ${detectiveT1 === player.id || detectiveT2 === player.id ? "bg-indigo-800 border-indigo-500" : ""}`}
                              onClick={() => {
                                if (!detectiveT1 || detectiveT1 === player.id) setDetectiveT1(player.id);
                                else if (!detectiveT2 || detectiveT2 === player.id) setDetectiveT2(player.id);
                                else { setDetectiveT1(player.id); setDetectiveT2(null); }
                              }}
                            >{player.name}</Button>
                          ))}
                          {detectiveT1 && detectiveT2 && (
                            <Button
                              size="sm"
                              className="w-full bg-indigo-600 hover:bg-indigo-700"
                              onClick={() => {
                                socket?.emit("detective_action", { target1Id: detectiveT1, target2Id: detectiveT2 });
                                setDetectiveSubmitted(true);
                              }}
                            >조사 제출</Button>
                          )}
                        </div>
                      )
                    ) : actionSubmitted ? (
                      <p className="text-green-400 text-sm">행동이 제출되었습니다.</p>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-slate-300 text-xs mb-2">
                          {["마피아","스파이","암살자","폭탄마","저격수"].includes(myRole.role)
                            ? "공격 대상 선택:"
                            : myRole.role === "의사" || myRole.role === "보디가드"
                            ? "보호 대상 선택:"
                            : myRole.role === "경찰"
                            ? "조사 대상 선택:"
                            : myRole.role === "독살자"
                            ? "독 투여 대상 선택:"
                            : "제거 대상 선택:"}
                        </p>
                        {alivePlayers
                          .filter(p => {
                            if (["마피아","스파이","암살자","폭탄마","저격수","독살자"].includes(myRole.role)) {
                              return !myRole.mafiaTeam?.some(m => m.id === p.id);
                            }
                            if (["의사","보디가드","경찰"].includes(myRole.role)) {
                              return p.id !== myId;
                            }
                            return true;
                          })
                          .map(player => (
                            <Button
                              key={player.id}
                              variant="outline"
                              size="sm"
                              className={`w-full border-slate-700 text-white hover:bg-slate-700 justify-start ${selectedTarget === player.id ? "bg-indigo-800 border-indigo-500" : ""}`}
                              onClick={() => handleNightAction(player.id)}
                              data-testid={`button-night-target-${player.id}`}
                            >
                              {player.name}
                            </Button>
                          ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Sniper Day Action */}
          {phase === "day" && myRole?.role === "저격수" && isAlive && !roomState?.sniperUsed && (
            <Card className="bg-red-950 border-red-800">
              <CardContent className="pt-4">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full border-red-600 text-red-300 hover:bg-red-900"
                  onClick={() => setShowSniperPicker(!showSniperPicker)}
                  data-testid="button-sniper-shoot"
                >
                  🎯 저격 사용 (1회 한정)
                </Button>
                {showSniperPicker && (
                  <div className="mt-2 space-y-1">
                    {alivePlayers.filter(p => p.id !== myId && !myRole.mafiaTeam?.some(m => m.id === p.id)).map(p => (
                      <Button
                        key={p.id}
                        variant="ghost"
                        size="sm"
                        className="w-full text-red-200 hover:bg-red-900 justify-start"
                        onClick={() => {
                          socket?.emit("sniper_shot", { targetId: p.id });
                          setShowSniperPicker(false);
                        }}
                        data-testid={`button-sniper-target-${p.id}`}
                      >{p.name}</Button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Reporter Day Action */}
          {phase === "day" && myRole?.role === "기자" && isAlive && !reporterUsed && (
            <Card className="bg-amber-950 border-amber-800">
              <CardContent className="pt-4">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full border-amber-600 text-amber-300 hover:bg-amber-900"
                  onClick={() => setShowReporterPicker(!showReporterPicker)}
                  data-testid="button-reporter-reveal"
                >
                  <Megaphone className="w-4 h-4 mr-2" />
                  특종 발표
                </Button>
                {showReporterPicker && (
                  <div className="mt-2 space-y-1">
                    {alivePlayers.map(p => (
                      <Button
                        key={p.id}
                        variant="ghost"
                        size="sm"
                        className="w-full text-amber-200 hover:bg-amber-900 justify-start"
                        onClick={() => handleReporterReveal(p.id)}
                        data-testid={`button-reporter-target-${p.id}`}
                      >
                        {p.name}
                      </Button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Vote hint for alive non-mafia during night */}
          {phase === "night" && isAlive && myRole && !NIGHT_ACTION_ROLES.includes(myRole.role) && (
            <div className="text-center text-slate-600 text-xs py-2">
              낮이 되면 투표로 마피아를 찾아내세요
            </div>
          )}

          {/* Skip Request Button (night/day only, alive players) */}
          {isAlive && (phase === "night" || phase === "day") && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <Button
                variant="outline"
                size="sm"
                className={`w-full border-slate-600 text-slate-300 hover:bg-slate-700 transition-colors ${mySkipRequested ? "bg-slate-700 border-slate-400" : ""}`}
                onClick={() => {
                  if (mySkipRequested) return;
                  socket?.emit("skip_request");
                  setMySkipRequested(true);
                }}
                disabled={mySkipRequested}
                data-testid="button-skip-request"
              >
                {mySkipRequested ? `스킵 동의 (${skipCount}/${skipTotal}명)` : `다음으로 스킵 (${skipCount}/${skipTotal}명)`}
              </Button>
            </motion.div>
          )}

          {/* Vote Complete Countdown */}
          <AnimatePresence>
            {phase === "vote" && voteCompleteCountdown !== null && (
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
              >
                <Card className="bg-orange-950 border-orange-700">
                  <CardContent className="pt-4 pb-3 text-center">
                    <p className="text-orange-200 text-sm font-semibold">모두 투표 완료!</p>
                    <p className="text-orange-100 text-2xl font-mono font-bold mt-1">{voteCompleteCountdown}초</p>
                    <p className="text-orange-400 text-xs mt-1">후 결과 발표</p>
                  </CardContent>
                </Card>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Chat Panel */}
        <div className="lg:col-span-2">
          <Card className={`bg-slate-900 border-slate-800 h-full flex flex-col ${phase === "day" ? "ring-1 ring-yellow-900" : phase === "vote" ? "ring-1 ring-orange-900" : ""}`}>
            <CardHeader className="pb-3 flex-shrink-0">
              <CardTitle className={`text-base flex items-center ${chatInfo.color}`}>
                {isSpectator ? <Ghost className="w-4 h-4 mr-2 text-slate-400" /> : null}
                {chatInfo.label}
                {chatInfo.badge}
              </CardTitle>
              {isSpectator && (
                <p className="text-slate-500 text-xs mt-1">유령 채팅 — 죽은 플레이어끼리만 보입니다</p>
              )}
              {!isSpectator && phase === "day" && (
                <p className="text-slate-500 text-xs mt-1">마피아를 찾아내기 위해 자유롭게 토론하세요</p>
              )}
              {!isSpectator && phase === "vote" && (
                <p className="text-slate-500 text-xs mt-1">왼쪽 플레이어 목록에서 처형할 대상을 선택하세요</p>
              )}
            </CardHeader>
            <CardContent className="flex flex-col flex-1 gap-3 min-h-0">
              <ScrollArea className="flex-1 h-[400px] lg:h-[500px] pr-2">
                <div className="space-y-2">
                  {messages.map((msg, i) => (
                    <motion.div
                      key={i}
                      initial={{ opacity: 0, x: -5 }}
                      animate={{ opacity: 1, x: 0 }}
                      className={`text-sm ${msg.senderId === "system" ? "text-center text-slate-500 italic py-1" : ""}`}
                    >
                      {msg.senderId !== "system" && (
                        <span className={`font-semibold ${
                          msg.isMafiaChat ? "text-red-400" :
                          msg.isDead ? "text-slate-500" :
                          msg.senderId === myId ? "text-blue-300" : "text-slate-300"
                        }`}>
                          {msg.isDead && (
                            <Ghost className="w-3 h-3 inline mr-1 opacity-60" />
                          )}
                          {msg.senderName}:{" "}
                        </span>
                      )}
                      <span className={
                        msg.isDead ? "text-slate-500 italic" :
                        msg.senderId === "system" ? "" :
                        "text-slate-200"
                      }>
                        {msg.message}
                      </span>
                    </motion.div>
                  ))}
                  <div ref={chatEndRef} />
                </div>
              </ScrollArea>

              {canChat ? (
                <div className="flex gap-2 flex-shrink-0">
                  <Input
                    placeholder={
                      isSpectator
                        ? "유령 채팅 (모두에게 보임)..."
                        : phase === "night" && myRole?.team === "mafia"
                        ? "마피아 채팅 (마피아만 볼 수 있음)..."
                        : phase === "day"
                        ? "회의 내용을 입력하세요..."
                        : phase === "vote"
                        ? "최후 변론을 입력하세요..."
                        : "메시지 입력..."
                    }
                    value={chatInput}
                    onChange={e => setChatInput(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && handleSendChat()}
                    className={`bg-slate-950 border-slate-700 text-white placeholder:text-slate-600 ${
                      isSpectator ? "border-slate-600" :
                      phase === "day" ? "focus:border-yellow-700" :
                      phase === "vote" ? "focus:border-orange-700" : ""
                    }`}
                    data-testid="input-game-chat"
                  />
                  <Button
                    size="sm"
                    onClick={handleSendChat}
                    className={`flex-shrink-0 ${
                      isSpectator ? "bg-slate-700 hover:bg-slate-600" :
                      phase === "day" ? "bg-yellow-700 hover:bg-yellow-600" :
                      phase === "vote" ? "bg-orange-700 hover:bg-orange-600" :
                      "bg-blue-600 hover:bg-blue-700"
                    }`}
                    data-testid="button-send-game-chat"
                  >
                    <Send className="w-4 h-4" />
                  </Button>
                </div>
              ) : (
                <div className="text-slate-600 text-xs text-center py-2 flex-shrink-0">
                  {phase === "night" ? "밤에는 채팅할 수 없습니다 (마피아팀 제외)" : ""}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
