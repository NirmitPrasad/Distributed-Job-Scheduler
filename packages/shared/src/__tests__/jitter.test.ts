import { describe, it, expect } from "vitest";
import { calculateBackoffDelay, RetryStrategy } from "../index";

describe("backoff jitter distribution", () => {
  it("produces statistically diverse delays", () => {
    const delays = new Set<number>();
    const base = 1000;

    for (let i = 0; i < 50; i++) {
      delays.add(
        calculateBackoffDelay({
          strategy: RetryStrategy.EXPONENTIAL_BACKOFF,
          attempt: 5,
          baseDelayMs: base,
          maxDelayMs: 120_000,
        })
      );
    }

    // With 50 random samples, we expect at least 10 unique delay values
    expect(delays.size).toBeGreaterThanOrEqual(10);
  });

  it("decorrelated jitter produces values in expected range for exponential", () => {
    const attempt = 4;
    const base = 500;
    const maxDelay = 60_000;
    const rawDelay = base * Math.pow(2, attempt); // 8000

    // Jitter factor = random(0.5, 1.0) => min result = 4000, max = 8000
    for (let i = 0; i < 100; i++) {
      const result = calculateBackoffDelay({
        strategy: RetryStrategy.EXPONENTIAL_BACKOFF,
        attempt,
        baseDelayMs: base,
        maxDelayMs: maxDelay,
      });
      expect(result).toBeGreaterThanOrEqual(Math.round(rawDelay * 0.5));
      expect(result).toBeLessThanOrEqual(rawDelay);
    }
  });
});
