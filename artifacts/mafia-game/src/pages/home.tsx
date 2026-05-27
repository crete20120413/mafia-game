import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useSocket } from "@/context/SocketContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Skull } from "lucide-react";

export default function Home() {
  const [playerName, setPlayerName] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [, setLocation] = useLocation();
  const { socket, connected } = useSocket();
  const { toast } = useToast();

  useEffect(() => {
    if (!socket) return;

    const onRoomJoined = (data: { roomCode: string }) => {
      setLocation(`/room/${data.roomCode}`);
    };

    const onError = (data: { message: string }) => {
      toast({
        title: "오류",
        description: data.message,
        variant: "destructive",
      });
    };

    socket.on("room_joined", onRoomJoined);
    socket.on("error", onError);

    return () => {
      socket.off("room_joined", onRoomJoined);
      socket.off("error", onError);
    };
  }, [socket, setLocation, toast]);

  const handleCreateRoom = () => {
    if (!playerName.trim()) {
      toast({ title: "오류", description: "이름을 입력해주세요.", variant: "destructive" });
      return;
    }
    socket?.emit("create_room", { playerName: playerName.trim() });
  };

  const handleJoinRoom = () => {
    if (!playerName.trim()) {
      toast({ title: "오류", description: "이름을 입력해주세요.", variant: "destructive" });
      return;
    }
    if (!roomCode.trim()) {
      toast({ title: "오류", description: "방 코드를 입력해주세요.", variant: "destructive" });
      return;
    }
    socket?.emit("join_room", { roomCode: roomCode.trim(), playerName: playerName.trim() });
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4">
      <div className="mb-8 flex flex-col items-center text-center">
        <Skull className="w-16 h-16 text-red-500 mb-4 animate-pulse" />
        <h1 className="text-5xl font-extrabold text-white tracking-wider font-serif">마피아 게임</h1>
        <p className="text-slate-400 mt-2 font-light tracking-widest">누군가는 거짓말을 하고 있다.</p>
      </div>

      <Card className="w-full max-w-md bg-slate-900 border-slate-800 shadow-2xl shadow-red-900/10">
        <CardHeader>
          <CardTitle className="text-white text-2xl">입장하기</CardTitle>
          <CardDescription className="text-slate-400">게임에 참여할 이름을 입력하세요</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <Label htmlFor="playerName" className="text-slate-300">이름</Label>
            <Input
              id="playerName"
              placeholder="당신의 이름"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              className="bg-slate-950 border-slate-800 text-white placeholder:text-slate-600 focus-visible:ring-red-500"
              data-testid="input-player-name"
            />
          </div>

          <div className="space-y-4 pt-4 border-t border-slate-800">
            <Button
              className="w-full bg-red-600 hover:bg-red-700 text-white"
              onClick={handleCreateRoom}
              disabled={!connected}
              data-testid="button-create-room"
            >
              방 만들기
            </Button>
            
            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-slate-800" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-slate-900 px-2 text-slate-500">또는</span>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="roomCode" className="text-slate-300">방 코드</Label>
              <div className="flex gap-2">
                <Input
                  id="roomCode"
                  placeholder="방 코드 입력"
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  className="bg-slate-950 border-slate-800 text-white placeholder:text-slate-600 uppercase focus-visible:ring-blue-500"
                  data-testid="input-room-code"
                />
                <Button
                  variant="secondary"
                  className="bg-blue-600 hover:bg-blue-700 text-white"
                  onClick={handleJoinRoom}
                  disabled={!connected}
                  data-testid="button-join-room"
                >
                  방 참가
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
      
      {!connected && (
        <p className="mt-8 text-sm text-red-400">서버에 연결하는 중...</p>
      )}
    </div>
  );
}
