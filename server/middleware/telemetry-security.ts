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

const clientCache = new Map<string, CachedClientSecurity>()
const CACHE_TTL_MS = 5 * 60 * 1000 // 5 minutes

export async function authorizeTelemetryUpload(
  apiKey: string,
  projectId: string,
  origin: string | null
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
    const formattedOrigin = origin.trim().toLowerCase()
    const isAllowed = cached.allowedOrigins.some((allowed) => {
      if (allowed === '*') return true
      if (allowed.startsWith('*.')) {
        const domain = allowed.substring(2)
        return formattedOrigin.endsWith(domain)
      }
      return allowed === formattedOrigin
    })

    if (!isAllowed) {
      return { authorized: false, statusCode: 403, message: 'Origin domain is not whitelisted' }
    }
  }

  return { authorized: true, statusCode: 200, message: 'Authorized' }
}

export const telemetrySecurity = new Elysia()
  .derive({ as: 'global' }, ({ headers, request }: any) => {
    const apiKey = headers['x-api-key']
    const projectId = headers['x-project-id'] || headers['x-tenant-id']
    const origin = headers['origin'] || request.headers.get('origin')

    return {
      telemetryCredentials: { apiKey, projectId, origin }
    }
  })
  .macro(({ onBeforeHandle }) => ({
    isSecureTelemetry(enabled: boolean) {
      if (!enabled) return

      onBeforeHandle(async ({ telemetryCredentials, set }: any) => {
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
