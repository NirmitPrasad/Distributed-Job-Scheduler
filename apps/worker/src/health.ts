import express from "express";
import { createServer } from "http";
import prisma from "@codity/db";
import { logger } from "./lib/logger.js";

const app = express();
const server = createServer(app);

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    workerId: process.env.WORKER_ID || "unknown",
    timestamp: new Date().toISOString(),
  });
});

app.get("/ready", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ready", database: "connected" });
  } catch {
    res.status(503).json({ status: "not ready", database: "disconnected" });
  }
});

export function setupHealthServer() {
  const PORT = parseInt(process.env.WORKER_HEALTH_PORT || "3002", 10);
  server.listen(PORT, () => {
    logger.info({ port: PORT }, "Worker health server started");
  });
}

export { server };
