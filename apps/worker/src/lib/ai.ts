import { GoogleGenAI } from "@google/genai";
import { logger } from "./logger.js";
import prisma, { getShard } from "@codity/db";

// Use a dummy key if none provided so the app doesn't crash on startup during local dev
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "dummy",
});

/**
 * Asynchronously generates an AI root-cause analysis for a failed job
 * and appends it to the DeadLetterQueueEntry.
 */
export async function generateFailureSummary(jobId: string, queueId: string, errorMessage: string, errorStack?: string) {
  try {
    if (process.env.GEMINI_API_KEY === "dummy-gemini-api-key" || !process.env.GEMINI_API_KEY) {
      logger.warn({ jobId }, "Skipping AI summary generation (no valid GEMINI_API_KEY)");
      return;
    }

    const shard = getShard(queueId);
    const job = await shard.job.findUnique({
      where: { id: jobId },
      select: { payload: true, queueName: true, type: true },
    });

    if (!job) return;

    logger.info({ jobId }, "Generating AI failure summary using Gemini...");

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: `
Queue: ${job.queueName}
Type: ${job.type}
Payload: ${JSON.stringify(job.payload, null, 2)}
Error Message: ${errorMessage}
Stack Trace:
${errorStack || "No stack trace provided"}
      `,
      config: {
        systemInstruction: "You are an elite debugging assistant. Analyze the provided job failure and provide a clear, concise 1-2 sentence root-cause summary. Do not include introductory text like 'The issue is'. Just state the technical root cause and a potential fix.",
        maxOutputTokens: 150,
        temperature: 0.2,
      },
    });

    const aiSummary = response.text?.trim();

    if (aiSummary) {
      await shard.deadLetterQueueEntry.update({
        where: { jobId },
        data: { aiSummary },
      });
      logger.info({ jobId }, "AI failure summary generated successfully");
    }
  } catch (err) {
    logger.error({ err, jobId }, "Failed to generate AI failure summary");
  }
}
