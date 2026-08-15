import jwt from 'jsonwebtoken'
import { Elysia } from 'elysia'
import { db } from '../db/mysql'
import { portalUsers } from '../db/schema'
import { eq } from 'drizzle-orm'

const isProduction = process.env.NODE_ENV === 'production'
const envSecret = process.env.JWT_SECRET

// Fail fast in production: a missing JWT_SECRET would make every token forgeable.
if (!envSecret) {
  if (isProduction) {
    throw new Error('JWT_SECRET environment variable is required in production')
  }
  console.warn('[auth] WARNING: JWT_SECRET is not set. Using an insecure dev-only secret. Never run this in production.')
}

// S10: never accept the documented placeholder secret, even in development.
if (envSecret && envSecret === 'change-this-to-a-long-random-secret-string') {
  throw new Error(
    'JWT_SECRET is set to the .env.example placeholder value. Generate a real random secret.'
  )
}

const JWT_SECRET = envSecret || 'dev-only-insecure-secret-do-not-use-in-production'

export interface UserPayload {
  id: number
  email: string
  role: 'ADMIN' | 'DEVELOPER' | 'TESTER'
  permissions?: string[]
  /** Token version (S4): bumped when role/permissions/active/password change. */
  ver?: number
  /** S1: per-user tenant scoping (undefined = all tenants, ADMIN-only). */
  tenantId?: string | null
}

export function generateToken(payload: UserPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '24h' })
}

export function verifyToken(token: string): UserPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET) as UserPayload
  } catch (err) {
    return null
  }
}

// --- S4: token freshness re-check -------------------------------------------------
// Tokens are signed with a `ver` claim. On each authenticated request we verify the
// user still exists, is active, and that their token_version matches `ver`. A short
// cache avoids a DB query per request while still invalidating changes within ~60s.

interface UserCheck {
  ver: number
  isActive: boolean
  expiresAt: number
}

const userCheckCache = new Map<number, UserCheck>()
const USER_CHECK_TTL_MS = 60_000

function cachedUserCheck(id: number, now: number): UserCheck | undefined {
  const entry = userCheckCache.get(id)
  if (entry && entry.expiresAt > now) return entry
  return undefined
}

async function checkUserValid(id: number, ver: number): Promise<boolean> {
  const now = Date.now()
  const cached = cachedUserCheck(id, now)
  if (cached) return cached.isActive && cached.ver === ver

  try {
    const [row] = await db
      .select({
        isActive: portalUsers.isActive,
        tokenVersion: portalUsers.tokenVersion,
      })
      .from(portalUsers)
      .where(eq(portalUsers.id, id))
      .limit(1)

    const entry: UserCheck = {
      isActive: row ? Boolean(row.isActive) : false,
      ver: row ? Number(row.tokenVersion) || 0 : 0,
      expiresAt: now + USER_CHECK_TTL_MS,
    }
    userCheckCache.set(id, entry)
    return entry.isActive && entry.ver === ver
  } catch (err) {
    // Fail closed on DB errors: prefer a cached decision, else reject.
    const fallback = cachedUserCheck(id, now)
    return fallback ? fallback.isActive && fallback.ver === ver : false
  }
}

export const authMiddleware = (app: Elysia) =>
  app.derive(
    async ({ headers, cookie }: { headers: Record<string, string | undefined>; cookie: any }): Promise<{ user: UserPayload | null }> => {
      // 1. Check secure HttpOnly Cookie first
      let token = cookie?.portal_token?.value

      // 2. Fallback to Bearer token inside Authorization Header
      if (!token) {
        const authHeader = headers['authorization']
        if (authHeader && authHeader.startsWith('Bearer ')) {
          token = authHeader.substring(7)
        }
      }

      if (!token) {
        return { user: null }
      }

      const payload = verifyToken(token)
      if (!payload) {
        return { user: null }
      }

      // 3. S4: reject stale/invalidated tokens
      const valid = await checkUserValid(payload.id, payload.ver || 0)
      if (!valid) {
        return { user: null }
      }

      return { user: payload }
    }
  )
