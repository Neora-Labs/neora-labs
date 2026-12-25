const MAX_KEYS = 4000;

/** Request timestamps per key. Lives in one server instance: it slows abuse down, it is not a global quota. */
const buckets = new Map<string, number[]>();

export type RateLimit = { limit: number; windowMs: number };
export type RateLimitResult = { ok: true } | { ok: false; retryAfterSeconds: number };

/** Vercel overwrites `x-forwarded-for`, so visitors cannot forge it in production. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

export function consumeRateLimit(key: string, { limit, windowMs }: RateLimit, now = Date.now()): RateLimitResult {
  const recent = (buckets.get(key) ?? []).filter((stamp) => stamp > now - windowMs);
  const allowed = recent.length < limit;
  if (allowed) recent.push(now);

  // Re-inserting keeps the map ordered by last use, so pruning drops the most idle keys.
  buckets.delete(key);
  buckets.set(key, recent);
  for (const oldest of buckets.keys()) {
    if (buckets.size <= MAX_KEYS) break;
    buckets.delete(oldest);
  }

  if (allowed) return { ok: true };
  return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000)) };
}

export function resetRateLimits() {
  buckets.clear();
}
