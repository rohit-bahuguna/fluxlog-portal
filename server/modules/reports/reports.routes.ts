import { Elysia } from 'elysia'
import { ReportsService } from './reports.service'
import { authMiddleware } from '../../middleware/auth.middleware'
import { checkRole } from '../../middleware/rbac.middleware'

export const reportsRoutes = new Elysia({ prefix: '/api/v1/reports' })
  .use(authMiddleware)
  .get('/overview', async ({ user, set }: any) => {
    if (!checkRole(user, ['ADMIN', 'DEVELOPER', 'TESTER'])) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    const data = await ReportsService.getOverview()
    return { status: 'success', data }
  })
  .get('/diagnostics', async ({ user, query, set }: any) => {
    if (!checkRole(user, ['ADMIN', 'DEVELOPER', 'TESTER'])) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    const tenantId = query?.tenantId
    const eventType = query?.eventType
    const page = Number(query?.page) || 1
    const limit = Number(query?.limit) || 50
    const data = await ReportsService.getAllDiagnostics(tenantId, eventType, page, limit)
    return { status: 'success', data }
  })
  .get('/errors', async ({ user, query, set }: any) => {
    if (!checkRole(user, ['ADMIN', 'DEVELOPER', 'TESTER'])) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    const tenantId = query?.tenantId
    const limit = Number(query?.limit) || 50
    const data = await ReportsService.getErrors(tenantId, limit)
    return { status: 'success', data }
  })
  .get('/session/:sessionId', async ({ user, params, set }: any) => {
    if (!checkRole(user, ['ADMIN', 'DEVELOPER'])) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Developer or Admin role required for Session Replay' }
    }
    const sessionId = params.sessionId
    const data = await ReportsService.getSessionReplay(sessionId)
    return { status: 'success', data }
  })
  .get('/freezes', async ({ user, query, set }: any) => {
    if (!checkRole(user, ['ADMIN', 'DEVELOPER', 'TESTER'])) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    const tenantId = query?.tenantId
    const limit = Number(query?.limit) || 50
    const data = await ReportsService.getFreezes(tenantId, limit)
    return { status: 'success', data }
  })
  .get('/actions', async ({ user, query, set }: any) => {
    if (!checkRole(user, ['ADMIN', 'DEVELOPER', 'TESTER'])) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    const tenantId = query?.tenantId
    const moduleName = query?.module
    const limit = Number(query?.limit) || 50
    const data = await ReportsService.getActionLogs(tenantId, moduleName, limit)
    return { status: 'success', data }
  })
  .get('/error-occurrences', async ({ user, query, set }: any) => {
    if (!checkRole(user, ['ADMIN', 'DEVELOPER', 'TESTER'])) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    const errorMessage = query?.errorMessage
    const url = query?.url
    const tenantId = query?.tenantId
    const data = await ReportsService.getErrorOccurrences(errorMessage, url, tenantId)
    return { status: 'success', data }
  })
