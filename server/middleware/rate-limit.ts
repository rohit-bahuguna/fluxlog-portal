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

export function createRateLimiter({ windowMs = 60_000, max = 20 }: RateLimitOptions = {}) {
  return (request: Request): boolean => {
    cleanup()

    const forwarded = request.headers.get('x-forwarded-for')
    const ip = forwarded ? forwarded.split(',')[0]!.trim() : 'unknown'
    const now = Date.now()

    const bucket = buckets.get(ip)
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(ip, { count: 1, resetAt: now + windowMs })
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
