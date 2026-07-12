import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { createServer } from "http";
import { config } from "./lib/config.js";
import { logger } from "./lib/logger.js";
import { requestId } from "./middleware/requestId.js";
import { errorHandler } from "./lib/errors.js";
import { setupWebSocket } from "./lib/websocket.js";
import { globalLimiter } from "./middleware/rateLimiter.js";

import healthRoutes from "./routes/health.js";
import authRoutes from "./routes/auth.js";
import orgRoutes from "./routes/organizations.js";
import projectRoutes from "./routes/projects.js";
import queueRoutes from "./routes/queues.js";
import jobRoutes from "./routes/jobs.js";
import workerRoutes from "./routes/workers.js";
import statsRoutes from "./routes/stats.js";
import internalRoutes from "./routes/internal.js";
import { initShardingConfig } from "@codity/db";

initShardingConfig();

const app = express();
const server = createServer(app);

// ── Middleware ─────────────────────────────────────────────────
app.use(helmet());
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use(requestId);
app.use(globalLimiter);

// ── Routes ────────────────────────────────────────────────────
app.use("/", healthRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/organizations", orgRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/queues", queueRoutes);
app.use("/api/jobs", jobRoutes);
app.use("/api/workers", workerRoutes);
app.use("/api/stats", statsRoutes);
app.use("/api/internal", internalRoutes);

// ── 404 ───────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } });
});

// ── Error handler ─────────────────────────────────────────────
app.use(errorHandler);

// ── WebSocket ─────────────────────────────────────────────────
setupWebSocket(server);

// ── Start ─────────────────────────────────────────────────────
server.listen(config.port, config.host, () => {
  logger.info({ port: config.port, host: config.host }, "API server started");
});

// ── Graceful shutdown ─────────────────────────────────────────
process.on("SIGTERM", () => {
  logger.info("SIGTERM received, shutting down gracefully...");
  server.close(() => {
    logger.info("Server closed");
    process.exit(0);
  });
});

process.on("SIGINT", () => {
  logger.info("SIGINT received, shutting down gracefully...");
  server.close(() => {
    logger.info("Server closed");
    process.exit(0);
  });
});

export default app;
