import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });

function getEnv(key: string, fallback?: string): string {
  const val = process.env[key] ?? fallback;
  if (val === undefined) {
    throw new Error(`Missing required env var: ${key}`);
  }
  return val;
}

export const config = {
  port: parseInt(getEnv("API_PORT", "3001"), 10),
  host: getEnv("API_HOST", "0.0.0.0"),
  nodeEnv: getEnv("NODE_ENV", "development"),
  jwtAccessSecret: getEnv("JWT_ACCESS_SECRET"),
  jwtRefreshSecret: getEnv("JWT_REFRESH_SECRET"),
  jwtAccessExpiry: getEnv("JWT_ACCESS_EXPIRY", "15m"),
  jwtRefreshExpiry: getEnv("JWT_REFRESH_EXPIRY", "7d"),
  rateLimitWindowMs: parseInt(getEnv("RATE_LIMIT_WINDOW_MS", "60000"), 10),
  rateLimitMax: parseInt(getEnv("RATE_LIMIT_MAX_REQUESTS", "100"), 10),
} as const;
