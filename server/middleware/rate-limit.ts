// Simple in-memory sliding-window rate limiter keyed by client IP.
// Sufficient for a single-instance internal portal; swap for a distributed
// store (e.g. Redis) if the portal is ever deployed multi-instance.

interface WindowBucket {
  count: number
  resetAt: number
}

const buckets = new Map<string, WindowBucket>()

function cleanup() {
  const now = Date.now()
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key)
  }
}

export interface RateLimitOptions {
  windowMs?: number
  max?: number
}

// S3: derive a stable per-client key. Trusted proxy headers are preferred
// (cf-connecting-ip / x-real-ip). When only x-forwarded-for is present we take the
// RIGHTMOST value — the one appended by the trusted proxy — so direct forgery of
// the leftmost values cannot rotate buckets. Requests with no proxy headers fall
// back to a fixed local key instead of a shared 'unknown' bucket.
export function resolveClientKey(request: Request): string {
  const cf = request.headers.get('cf-connecting-ip')
  if (cf) return cf.trim()

  const real = request.headers.get('x-real-ip')
  if (real) return real.trim()

  const xff = request.headers.get('x-forwarded-for')
  if (xff) {
    const parts = xff
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const rightmost = parts[parts.length - 1]
    if (rightmost) return rightmost
  }

  return 'local'
}

export function createRateLimiter({ windowMs = 60_000, max = 20 }: RateLimitOptions = {}) {
  return (request: Request): boolean => {
    cleanup()

    const key = resolveClientKey(request)
    const now = Date.now()

    const bucket = buckets.get(key)
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs })
      return true
    }

    bucket.count += 1
    return bucket.count <= max
  }
}

/** The fixed-size variant used by the login endpoint (strict: 10 req / min). */
export const loginRateLimiter = createRateLimiter({ windowMs: 60_000, max: 10 })

/** Looser limits for high-burst SDK ingest traffic. */
export const ingestRateLimiter = createRateLimiter({ windowMs: 60_000, max: 600 })

export function isJsonContentType(request: Request): boolean {
  const contentType = request.headers.get('content-type') || ''
  return contentType.toLowerCase().includes('application/json')
}
