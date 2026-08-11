import { Elysia, t } from 'elysia'
import { ClientsService } from './clients.service'
import { authMiddleware } from '../../middleware/auth.middleware'
import { checkRole } from '../../middleware/rbac.middleware'

export const clientsRoutes = new Elysia({ prefix: '/api/v1/clients' })
  .use(authMiddleware)

  // List all registered clients
  .get('/', async ({ user, set }: any) => {
    if (!checkRole(user, ['ADMIN', 'DEVELOPER', 'TESTER'])) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    const clients = await ClientsService.listClients()
    return { status: 'success', data: clients }
  })

  // Register a new client
  .post(
    '/',
    async ({ user, body, set }: any) => {
      if (!checkRole(user, ['ADMIN'])) {
        set.status = 403
        return { status: 'error', message: 'Forbidden: Admin access required' }
      }
      const { name, tenantId, allowedOrigins } = body
      try {
        const client = await ClientsService.registerClient(name, tenantId, allowedOrigins)
        return { status: 'success', data: client }
      } catch (err: any) {
        set.status = 400
        return { status: 'error', message: err.message }
      }
    },
    {
      body: t.Object({
        name: t.String(),
        tenantId: t.String(),
        allowedOrigins: t.Optional(t.String()),
      }),
    }
  )

  // Update client configuration (origins/status)
  .put(
    '/:id',
    async ({ user, params, body, set }: any) => {
      if (!checkRole(user, ['ADMIN'])) {
        set.status = 403
        return { status: 'error', message: 'Forbidden: Admin access required' }
      }
      const id = Number(params.id)
      const { isActive, allowedOrigins } = body
      try {
        await ClientsService.updateClient(id, isActive, allowedOrigins)
        return { status: 'success', message: 'Client configuration updated successfully' }
      } catch (err: any) {
        set.status = 400
        return { status: 'error', message: err.message }
      }
    },
    {
      body: t.Object({
        isActive: t.Boolean(),
        allowedOrigins: t.Union([t.String(), t.Null()]),
      }),
    }
  )
