import { beforeEach, describe, expect, it } from "vitest";
import type { NextRequest } from "next/server";
import {
  checkRateLimit,
  getClientIp,
  resetRateLimitsForTest,
} from "@/lib/rate-limit";

describe("getClientIp", () => {
  it("prioritizes x-vercel-forwarded-for over x-real-ip and x-forwarded-for", () => {
    const req = {
      headers: new Headers({
        "x-forwarded-for": "1.1.1.1, 2.2.2.2",
        "x-real-ip": "3.3.3.3",
        "x-vercel-forwarded-for": "9.9.9.9, 8.8.8.8",
      }),
    } as unknown as NextRequest;
    expect(getClientIp(req)).toBe("9.9.9.9");

    const reqNoVercel = {
      headers: new Headers({
        "x-forwarded-for": "1.1.1.1",
        "x-real-ip": "3.3.3.3",
      }),
    } as unknown as NextRequest;
    expect(getClientIp(reqNoVercel)).toBe("3.3.3.3");
  });
});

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
