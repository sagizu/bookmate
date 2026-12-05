interface Bucket {
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();

/**
 * Simple in-memory sliding-window rate limiter to protect API routes from abuse.
 */
export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  now = Date.now()
): { allowed: boolean; retryAfterSec: number } {
  const bucket = buckets.get(key) || { timestamps: [] };
  const cutoff = now - windowMs;
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= maxRequests) {
    const oldest = bucket.timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(key, bucket);
    return { allowed: false, retryAfterSec };
  }

  bucket.timestamps.push(now);
  buckets.set(key, bucket);

  // Prevent unbounded memory growth
  if (buckets.size > 1000) {
    for (const [k, b] of buckets.entries()) {
      if (b.timestamps.every((t) => t <= cutoff)) {
        buckets.delete(k);
      }
    }
  }

  return { allowed: true, retryAfterSec: 0 };
}

export function resetRateLimitsForTest(): void {
  buckets.clear();
}
