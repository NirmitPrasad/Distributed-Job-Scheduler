import { Router, Request, Response } from "express";
import { broadcast } from "../lib/websocket.js";

const router = Router();

// This endpoint receives internal events from the worker
// and broadcasts them via WebSocket to all connected clients.
router.post("/events", (req: Request, res: Response) => {
  const event = req.body;
  if (!event || !event.type) {
    res.status(400).json({ error: "Invalid event" });
    return;
  }

  broadcast(event);
  res.status(200).json({ success: true });
});

export default router;
