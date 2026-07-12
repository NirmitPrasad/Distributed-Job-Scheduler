import { Server as HttpServer } from "http";
import { WebSocketServer, WebSocket } from "ws";

const clients = new Set<WebSocket>();

export function setupWebSocket(server: HttpServer) {
  const wss = new WebSocketServer({ server, path: "/ws" });

  wss.on("connection", (ws) => {
    clients.add(ws);

    ws.on("close", () => clients.delete(ws));
    ws.on("error", () => clients.delete(ws));

    ws.send(JSON.stringify({ type: "connected", message: "Connected to Codity live feed" }));
  });

  return wss;
}

export function broadcast(event: { type: string; data: unknown }) {
  const message = JSON.stringify(event);
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  }
}
