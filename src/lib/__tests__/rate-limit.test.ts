import { beforeEach, describe, expect, it } from "vitest";
import { checkRateLimit, resetRateLimitsForTest } from "@/lib/rate-limit";

describe("checkRateLimit", () => {
  beforeEach(() => {
    resetRateLimitsForTest();
  });

  it("allows requests within window and blocks when limit exceeded", () => {
    const t0 = 1_000_000;
    expect(checkRateLimit("user-1", 2, 60_000, t0).allowed).toBe(true);
    expect(checkRateLimit("user-1", 2, 60_000, t0 + 1000).allowed).toBe(true);

    const blocked = checkRateLimit("user-1", 2, 60_000, t0 + 2000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);

    // Different user is unaffected
    expect(checkRateLimit("user-2", 2, 60_000, t0 + 2000).allowed).toBe(true);

    // Original user allowed again after window expires
    expect(checkRateLimit("user-1", 2, 60_000, t0 + 61_000).allowed).toBe(true);
  });
});
