import { Elysia } from 'elysia'
import { db } from '../db/mysql'
import { portalClients } from '../db/schema'
import { eq } from 'drizzle-orm'

interface CachedClientSecurity {
  tenantId: string
  isActive: boolean
  allowedOrigins: string[] | null
  expiresAt: number
}

export type TelemetryCredentials = {
  apiKey: string | undefined
  projectId: string | undefined
  origin: string | null | undefined
}

const clientCache = new Map<string, CachedClientSecurity>()
const CACHE_TTL_MS = 5 * 60 * 1000 // 5 minutes

/**
 * Match an incoming browser origin against an allowlist entry.
 * Supports:
 *   - `*`                     -> any origin
 *   - `https://example.com`   -> exact origin match
 *   - `*.example.com`         -> any subdomain of example.com (domain-boundary checked)
 */
export function isOriginAllowed(origin: string, allowed: string): boolean {
  const allowedEntry = allowed.trim().toLowerCase()
  if (allowedEntry === '*') return true

  if (allowedEntry.startsWith('*.')) {
    const domain = allowedEntry.substring(2)
    try {
      const hostname = new URL(origin).hostname.toLowerCase()
      // hostname.endsWith('.example.com') — never matches 'badexample.com'
      return hostname.endsWith('.' + domain)
    } catch {
      return false
    }
  }

  return origin.trim().toLowerCase() === allowedEntry
}

export function invalidateTelemetryCache(apiKey?: string) {
  if (apiKey) {
    clientCache.delete(apiKey)
  } else {
    clientCache.clear()
  }
}

export async function authorizeTelemetryUpload(
  apiKey: string,
  projectId: string,
  origin: string | null | undefined
): Promise<{ authorized: boolean; statusCode: number; message: string }> {
  const now = Date.now()
  let cached = clientCache.get(apiKey)

  if (!cached || cached.expiresAt <= now) {
    // Cache miss — Query MySQL database using Drizzle securely
    try {
      const [client] = await db
        .select({
          tenantId: portalClients.tenantId,
          isActive: portalClients.isActive,
          allowedOrigins: portalClients.allowedOrigins
        })
        .from(portalClients)
        .where(eq(portalClients.apiKey, apiKey))
        .limit(1)

      if (!client) {
        return { authorized: false, statusCode: 401, message: 'Invalid API Key' }
      }

      // Parse allowed origins
      let originsList: string[] | null = null
      if (client.allowedOrigins) {
        originsList = client.allowedOrigins.split(',').map((o) => o.trim().toLowerCase())
      }

      cached = {
        tenantId: client.tenantId,
        isActive: Boolean(client.isActive),
        allowedOrigins: originsList,
        expiresAt: now + CACHE_TTL_MS
      }

      clientCache.set(apiKey, cached)
    } catch (err: any) {
      console.error('Database query error during telemetry auth:', err)
      return { authorized: false, statusCode: 500, message: 'Internal Server Error' }
    }
  }

  // 1. Check if client is active
  if (!cached.isActive) {
    return { authorized: false, statusCode: 403, message: 'Client account is suspended' }
  }

  // 2. Verify key-to-project association
  if (cached.tenantId !== projectId) {
    return { authorized: false, statusCode: 403, message: 'API key is not authorized for this project ID' }
  }

  // 3. Verify CORS Origin
  if (origin && cached.allowedOrigins && cached.allowedOrigins.length > 0) {
    const isAllowed = cached.allowedOrigins.some((allowed) => isOriginAllowed(origin, allowed))

    if (!isAllowed) {
      return { authorized: false, statusCode: 403, message: 'Origin domain is not whitelisted' }
    }
  }

  return { authorized: true, statusCode: 200, message: 'Authorized' }
}

export const telemetrySecurity = new Elysia()
  .derive(
    { as: 'global' },
    ({ headers, request }: { headers: Record<string, string | undefined>; request: Request }): { telemetryCredentials: TelemetryCredentials } => {
      const apiKey = headers['x-api-key']
      const projectId = headers['x-project-id'] || headers['x-tenant-id']
      const origin = headers['origin'] || request.headers.get('origin')

      return {
        telemetryCredentials: { apiKey, projectId, origin }
      }
    }
  )
  .macro(({ onBeforeHandle }) => ({
    isSecureTelemetry(enabled: boolean) {
      if (!enabled) return

      onBeforeHandle(async ({ telemetryCredentials, set }: { telemetryCredentials: TelemetryCredentials; set: any }) => {
        const { apiKey, projectId, origin } = telemetryCredentials

        if (!apiKey) {
          set.status = 401
          return { status: 'error', message: 'Missing x-api-key header' }
        }

        if (!projectId) {
          set.status = 401
          return { status: 'error', message: 'Missing x-project-id header' }
        }

        const auth = await authorizeTelemetryUpload(apiKey, projectId, origin)

        if (!auth.authorized) {
          set.status = auth.statusCode
          return { status: 'error', message: auth.message }
        }
      })
    }
  }))
