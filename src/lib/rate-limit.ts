import type { NextRequest } from "next/server";

interface Bucket {
  timestamps: number[];
}

const MAX_BUCKETS = 1000;
const buckets = new Map<string, Bucket>();

/**
 * Extract best-effort client IP from Vercel / proxy headers for dual-key rate limiting.
 */
export function getClientIp(request: NextRequest): string {
  const vercelIp = request.headers.get("x-vercel-forwarded-for");
  if (vercelIp) {
    const first = vercelIp.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return "unknown";
}

/**
 * Sliding-window in-memory rate limiter with hard LRU eviction to protect API routes.
 */
export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  now = Date.now()
): { allowed: boolean; retryAfterSec: number } {
  const existing = buckets.get(key);
  const timestamps = (existing?.timestamps || []).filter(
    (t) => t > now - windowMs
  );

  // Refresh LRU position
  if (existing) buckets.delete(key);

  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0];
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + windowMs - now) / 1000)
    );
    buckets.set(key, { timestamps });
    return { allowed: false, retryAfterSec };
  }

  timestamps.push(now);
  buckets.set(key, { timestamps });

  // Hard LRU cap prevents unbounded memory under key-spray attacks
  while (buckets.size > MAX_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (!oldestKey) break;
    buckets.delete(oldestKey);
  }

  return { allowed: true, retryAfterSec: 0 };
}

export function resetRateLimitsForTest(): void {
  buckets.clear();
}
