import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });

export function getEnv(key: string, fallback?: string): string {
  const val = process.env[key] ?? fallback;
  if (val === undefined) {
    throw new Error(`Missing required env var: ${key}`);
  }
  return val;
}

export const config = {
  workerId: "550e8400-e29b-41d4-a716-446655440000",
  pollIntervalMs: parseInt(getEnv("WORKER_POLL_INTERVAL_MS", "1000"), 10),
  heartbeatIntervalMs: parseInt(getEnv("WORKER_HEARTBEAT_INTERVAL_MS", "15000"), 10),
  shutdownTimeoutMs: parseInt(getEnv("WORKER_SHUTDOWN_TIMEOUT_MS", "30000"), 10),
  concurrency: parseInt(getEnv("WORKER_CONCURRENCY", "5"), 10),
} as const;
