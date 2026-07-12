import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { calculateBackoffDelay, isDuplicateIdempotencyKey } from "../index";

describe("calculateBackoffDelay", () => {
  beforeEach(() => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("FIXED_DELAY returns base delay with jitter", () => {
    // With random=0.5, jitter = 0.5 + 0.5*0.5 = 0.75
    // delay = 1000 * 0.75 = 750
    const delay = calculateBackoffDelay({
      strategy: "FIXED_DELAY" as any,
      attempt: 1,
      baseDelayMs: 1000,
      maxDelayMs: 60000,
    });
    expect(delay).toBe(750);
  });

  it("LINEAR_BACKOFF multiplies base by attempt", () => {
    // delay = 1000 * 2 * 0.75 = 1500
    const delay = calculateBackoffDelay({
      strategy: "LINEAR_BACKOFF" as any,
      attempt: 2,
      baseDelayMs: 1000,
      maxDelayMs: 60000,
    });
    expect(delay).toBe(1500);
  });

  it("EXPONENTIAL_BACKOFF grows exponentially", () => {
    // attempt=1: 1000 * 2^1 * 0.75 = 1500
    // attempt=2: 1000 * 2^2 * 0.75 = 3000
    // attempt=3: 1000 * 2^3 * 0.75 = 6000
    const d1 = calculateBackoffDelay({
      strategy: "EXPONENTIAL_BACKOFF" as any,
      attempt: 1,
      baseDelayMs: 1000,
      maxDelayMs: 60000,
    });
    const d2 = calculateBackoffDelay({
      strategy: "EXPONENTIAL_BACKOFF" as any,
      attempt: 2,
      baseDelayMs: 1000,
      maxDelayMs: 60000,
    });
    const d3 = calculateBackoffDelay({
      strategy: "EXPONENTIAL_BACKOFF" as any,
      attempt: 3,
      baseDelayMs: 1000,
      maxDelayMs: 60000,
    });

    expect(d1).toBe(1500);
    expect(d2).toBe(3000);
    expect(d3).toBe(6000);
  });

  it("clamps to maxDelayMs", () => {
    // attempt=10: 1000 * 2^10 = 1024000 * 0.75 = 768000, clamped to 50000
    const delay = calculateBackoffDelay({
      strategy: "EXPONENTIAL_BACKOFF" as any,
      attempt: 10,
      baseDelayMs: 1000,
      maxDelayMs: 50000,
    });
    expect(delay).toBe(50000);
  });

  it("jitter factor varies between 0.5 and 1.0", () => {
    // Test multiple random values
    const results: number[] = [];

    vi.restoreAllMocks();

    for (let i = 0; i < 20; i++) {
      results.push(
        calculateBackoffDelay({
          strategy: "EXPONENTIAL_BACKOFF" as any,
          attempt: 3,
          baseDelayMs: 1000,
          maxDelayMs: 100000,
        })
      );
    }

    // All results should be between 4000 (1000*8*0.5) and 8000 (1000*8*1.0)
    for (const r of results) {
      expect(r).toBeGreaterThanOrEqual(4000);
      expect(r).toBeLessThanOrEqual(8000);
    }

    // Results should not all be the same (jitter adds variance)
    const unique = new Set(results);
    expect(unique.size).toBeGreaterThan(1);
  });

  it("attempt=0 returns base delay", () => {
    const delay = calculateBackoffDelay({
      strategy: "EXPONENTIAL_BACKOFF" as any,
      attempt: 0,
      baseDelayMs: 1000,
      maxDelayMs: 60000,
    });
    // 1000 * 2^0 * 0.75 = 750
    expect(delay).toBe(750);
  });
});

describe("isDuplicateIdempotencyKey", () => {
  it("returns false for null", () => {
    expect(isDuplicateIdempotencyKey(null)).toBe(false);
  });

  it("returns false for undefined", () => {
    expect(isDuplicateIdempotencyKey(undefined)).toBe(false);
  });

  it("returns true for existing key", () => {
    expect(isDuplicateIdempotencyKey("existing-key")).toBe(true);
  });
});
