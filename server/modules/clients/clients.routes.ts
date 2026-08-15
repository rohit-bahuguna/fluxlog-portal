import { Elysia, t } from 'elysia'
import type { Static } from '@sinclair/typebox'
import { ClientsService } from './clients.service'
import { authMiddleware, type UserPayload } from '../../middleware/auth.middleware'
import { checkRole, checkPermission } from '../../middleware/rbac.middleware'

const createClientSchema = t.Object({
  name: t.String(),
  tenantId: t.String(),
  allowedOrigins: t.Optional(t.String()),
})

const updateClientSchema = t.Object({
  isActive: t.Boolean(),
  allowedOrigins: t.Union([t.String(), t.Null()]),
})

function maskApiKey(key: string): string {
  if (!key) return 'flux_live_••••••••'
  if (key.length <= 16) return `${key.slice(0, 10)}••••`
  return `${key.slice(0, 14)}••••••••${key.slice(-4)}`
}

export const clientsRoutes = new Elysia({ prefix: '/api/v1/clients' })
  .use(authMiddleware)

  // List all registered clients
  .get('/', async ({ user, set }: { user: UserPayload | null; set: any }) => {
    if (!checkRole(user, ['ADMIN', 'DEVELOPER', 'TESTER'])) {
      set.status = 403
      return { status: 'error', message: 'Forbidden' }
    }
    const clients = await ClientsService.listClients()
    const hasViewPasswords = checkPermission(user, 'view_passwords')
    const isAdmin = user?.role === 'ADMIN'
    const processedClients = clients.map((c: any) => {
      const tenant_id = c.tenantId
      const apiKey = hasViewPasswords ? c.apiKey : maskApiKey(c.apiKey)
      // S12: non-admin users do not see origin allowlists or creation metadata.
      if (!isAdmin) {
        return { id: c.id, name: c.name, tenantId: c.tenantId, tenant_id, apiKey, isActive: c.isActive }
      }
      return { ...c, tenant_id, apiKey }
    })
    return { status: 'success', data: processedClients }
  })

  // Register a new client
  .post(
    '/',
    async ({ user, body, set }: { user: UserPayload | null; body: Static<typeof createClientSchema>; set: any }) => {
      if (!checkPermission(user, 'manage_clients')) {
        set.status = 403
        return { status: 'error', message: 'Forbidden: Missing manage_clients permission' }
      }
      const { name, tenantId, allowedOrigins } = body
      try {
        const client = await ClientsService.registerClient(name, tenantId, allowedOrigins)
        const hasViewPasswords = checkPermission(user, 'view_passwords')
        const apiKey = hasViewPasswords ? client.apiKey : maskApiKey(client.apiKey)
        return {
          status: 'success',
          data: {
            ...client,
            tenant_id: client.tenantId,
            apiKey,
          }
        }
      } catch (err: any) {
        console.error('[clients] register error:', err?.message || err)
        set.status = 400
        return { status: 'error', message: 'Failed to register client. The tenant ID may already be in use.' }
      }
    },
    {
      body: createClientSchema,
    }
  )

  // Update client configuration (origins/status)
  .put(
    '/:id',
    async ({ user, params, body, set }: { user: UserPayload | null; params: { id: string }; body: Static<typeof updateClientSchema>; set: any }) => {
      return updateClientHandler(user, params, body, set)
    },
    {
      body: updateClientSchema,
    }
  )

  // C2: PATCH alias — the dashboard UI uses PATCH for client updates.
  .patch(
    '/:id',
    async ({ user, params, body, set }: { user: UserPayload | null; params: { id: string }; body: Static<typeof updateClientSchema>; set: any }) => {
      return updateClientHandler(user, params, body, set)
    },
    {
      body: updateClientSchema,
    }
  )

async function updateClientHandler(user: UserPayload | null, params: { id: string }, body: Static<typeof updateClientSchema>, set: any) {
  if (!checkPermission(user, 'manage_clients')) {
    set.status = 403
    return { status: 'error', message: 'Forbidden: Missing manage_clients permission' }
  }
  const id = Number(params.id)
  const { isActive, allowedOrigins } = body
  try {
    await ClientsService.updateClient(id, isActive, allowedOrigins)
    return { status: 'success', message: 'Client configuration updated successfully' }
  } catch (err: any) {
    console.error('[clients] update error:', err?.message || err)
    set.status = 400
    return { status: 'error', message: 'Failed to update client configuration' }
  }
}
