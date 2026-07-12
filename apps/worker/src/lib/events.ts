import { Job } from "@codity/db";
import { logger } from "./logger.js";

const API_URL = process.env.API_URL || "http://localhost:3001";

export async function publishJobEvent(type: string, job: Job | Partial<Job>) {
  try {
    await fetch(`${API_URL}/api/internal/events`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ type, data: job }),
    });
  } catch (err) {
    logger.warn({ err, type, jobId: job.id }, "Failed to publish job event to API");
  }
}
