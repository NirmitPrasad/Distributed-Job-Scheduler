// ──────────────────────────────────────────────────────────────────
// Backoff / Retry — pure, testable functions
// ──────────────────────────────────────────────────────────────────

import { RetryStrategy } from "./enums.js";

/**
 * Calculates the delay before the next retry attempt.
 *
 * Strategies:
 * - FIXED_DELAY:         delay = baseDelay
 * - LINEAR_BACKOFF:      delay = baseDelay * attempt
 * - EXPONENTIAL_BACKOFF: delay = baseDelay * 2^attempt
 *
 * All strategies apply decorrelated jitter:
 *   jitter = random(0, 1)
 *   finalDelay = min(delay * (0.5 + jitter * 0.5), maxDelay)
 *
 * Decorrelated jitter formula (AWS Architecture Blog):
 *   sleep = min(cap, random(base, previous * 3))
 * We use a simplified variant that avoids needing state:
 *   sleep = min(cap, base * 2^attempt * random(0.5, 1.0))
 *
 * @see https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/
 */
export function calculateBackoffDelay(params: {
  strategy: RetryStrategy;
  attempt: number;
  baseDelayMs: number;
  maxDelayMs: number;
}): number {
  const { strategy, attempt, baseDelayMs, maxDelayMs } = params;

  let delay: number;

  switch (strategy) {
    case RetryStrategy.FIXED_DELAY:
      delay = baseDelayMs;
      break;

    case RetryStrategy.LINEAR_BACKOFF:
      delay = baseDelayMs * attempt;
      break;

    case RetryStrategy.EXPONENTIAL_BACKOFF:
      delay = baseDelayMs * Math.pow(2, attempt);
      break;
  }

  // Apply decorrelated jitter: final = min(cap, delay * random(0.5, 1.0))
  const jitterFactor = 0.5 + Math.random() * 0.5;
  const jitteredDelay = Math.round(delay * jitterFactor);

  return Math.min(jitteredDelay, maxDelayMs);
}

/**
 * Idempotency check helper.
 * Returns true if the given key has already been seen.
 */
export function isDuplicateIdempotencyKey(
  existingKey: string | null | undefined
): boolean {
  return existingKey !== null && existingKey !== undefined;
}
