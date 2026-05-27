import { Router } from "express";
import { getRoom } from "../game/gameManager.js";

const router = Router();

router.get("/rooms/:roomCode", (req, res) => {
  const room = getRoom(req.params.roomCode.toUpperCase());
  if (!room) {
    res.status(404).json({ error: "방을 찾을 수 없습니다." });
    return;
  }

  const players = Array.from(room.players.values()).map((p) => ({
    id: p.id,
    name: p.name,
    isAlive: p.isAlive,
    isHost: p.isHost,
  }));

  res.json({
    roomCode: room.roomCode,
    hostName: room.players.get(room.hostId)?.name ?? "",
    players,
    status: room.status,
    mafiaCount: room.mafiaCount,
    neutralCount: room.neutralCount,
  });
});

export default router;
