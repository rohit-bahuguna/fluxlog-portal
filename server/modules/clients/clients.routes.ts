import { Elysia } from 'elysia'
import { ClientsService } from './clients.service'
import { authMiddleware } from '../../middleware/auth.middleware'
import { checkRole } from '../../middleware/rbac.middleware'

export const clientsRoutes = new Elysia({ prefix: '/api/v1/clients' })
  .use(authMiddleware)
  .get('/', async ({ user, set }: any) => {
    if (!checkRole(user, ['ADMIN', 'DEVELOPER', 'TESTER'])) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    const clients = await ClientsService.listClients()
    return { status: 'success', data: clients }
  })
  .post('/', async ({ user, body, set }: any) => {
    if (!checkRole(user, ['ADMIN'])) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Admin access required' }
    }
    const { name, tenantId } = body || {}
    if (!name || !tenantId) {
      set.status = 400
      return { status: 'error', message: 'Name and tenantId are required' }
    }
    try {
      const client = await ClientsService.registerClient(name, tenantId)
      return { status: 'success', data: client }
    } catch (err: any) {
      set.status = 400
      return { status: 'error', message: err.message }
    }
  })
