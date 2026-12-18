// Small fixed-window limiter for Edge middleware. State is per server instance;
// on Vercel that means "best effort per edge worker", not a distributed quota.
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

function clientKey(request: Request, scope: string) {
  // Vercel sets x-vercel-forwarded-for; local/dev falls back to the usual headers.
  const forwarded = request.headers.get("x-vercel-forwarded-for")
    ?? request.headers.get("x-forwarded-for")
    ?? request.headers.get("x-real-ip")
    ?? "local";
  const ip = forwarded.split(",")[0].trim() || "unknown";
  return `${scope}:${ip}`;
}

/** Returns the allowed state plus the standard rate-limit response headers. */
export function rateLimit(request: Request, scope: string, limit: number, windowMs = 60_000) {
  const now = Date.now();
  const key = clientKey(request, scope);
  let bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }
  // Prevent unbounded growth in a long-lived worker.
  if (buckets.size > 5_000) {
    for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
  }

  bucket.count += 1;
  const remaining = Math.max(0, limit - bucket.count);
  const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  const headers = {
    "X-RateLimit-Limit": String(limit),
    "X-RateLimit-Remaining": String(remaining),
    "X-RateLimit-Reset": String(Math.ceil(bucket.resetAt / 1000)),
  };

  return bucket.count > limit
    ? { allowed: false, retryAfter, headers }
    : { allowed: true, retryAfter, headers };
}
