import { Elysia } from 'elysia'
import { ReportsService } from './reports.service'
import { authMiddleware, type UserPayload } from '../../middleware/auth.middleware'
import { checkPermission, resolveTenant } from '../../middleware/rbac.middleware'

export const reportsRoutes = new Elysia({ prefix: '/api/v1/reports' })
  .use(authMiddleware)
  .get('/overview', async ({ user, query, set }: { user: UserPayload | null; query: any; set: any }) => {
    if (!checkPermission(user, 'view_overview')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing view_overview permission' }
    }
    const tenantId = resolveTenant(user, query?.tenantId)
    const data = await ReportsService.getOverview(tenantId)
    return { status: 'success', data }
  })
  .get('/trends', async ({ user, query, set }: { user: UserPayload | null; query: any; set: any }) => {
    if (!checkPermission(user, 'view_overview')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing view_overview permission' }
    }
    const hours = Number(query?.hours) || 24
    const tenantId = resolveTenant(user, query?.tenantId)
    const data = await ReportsService.getTrends(hours, tenantId)
    return { status: 'success', data }
  })
  .get('/client-card', async ({ user, query, set }: { user: UserPayload | null; query: any; set: any }) => {
    if (!checkPermission(user, 'view_overview')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing view_overview permission' }
    }
    const tenantId = resolveTenant(user, query?.tenantId)
    const data = await ReportsService.getClientCards(tenantId)
    return { status: 'success', data }
  })
  .get('/diagnostics', async ({ user, query, set }: { user: UserPayload | null; query: any; set: any }) => {
    if (!checkPermission(user, 'view_diagnostics')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing view_diagnostics permission' }
    }
    const tenantId = resolveTenant(user, query?.tenantId)
    const eventType = query?.eventType
    const page = Number(query?.page) || 1
    const limit = Number(query?.limit) || 50
    const data = await ReportsService.getAllDiagnostics(tenantId, eventType, page, limit)
    return { status: 'success', data }
  })
  .get('/errors', async ({ user, query, set }: { user: UserPayload | null; query: any; set: any }) => {
    if (!checkPermission(user, 'view_crash_center')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing view_crash_center permission' }
    }
    const tenantId = resolveTenant(user, query?.tenantId)
    const limit = Number(query?.limit) || 50
    const data = await ReportsService.getErrors(tenantId, limit)
    return { status: 'success', data }
  })
  .get('/session/:sessionId', async ({ user, query, params, set }: { user: UserPayload | null; query: any; params: any; set: any }) => {
    if (!checkPermission(user, 'view_session_replay')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing view_session_replay permission' }
    }
    const sessionId = params.sessionId
    const tenantId = resolveTenant(user, query?.tenantId)
    const data = await ReportsService.getSessionReplay(sessionId, tenantId)
    return { status: 'success', data }
  })
  .get('/freezes', async ({ user, query, set }: { user: UserPayload | null; query: any; set: any }) => {
    if (!checkPermission(user, 'view_diagnostics')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing view_diagnostics permission' }
    }
    const tenantId = resolveTenant(user, query?.tenantId)
    const limit = Number(query?.limit) || 50
    const data = await ReportsService.getFreezes(tenantId, limit)
    return { status: 'success', data }
  })
  .get('/actions', async ({ user, query, set }: { user: UserPayload | null; query: any; set: any }) => {
    if (!checkPermission(user, 'view_action_logs')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing view_action_logs permission' }
    }
    const tenantId = resolveTenant(user, query?.tenantId)
    const moduleName = query?.module
    const limit = Number(query?.limit) || 50
    const data = await ReportsService.getActionLogs(tenantId, moduleName, limit)
    return { status: 'success', data }
  })
  .get('/actions-snapshot', async ({ user, query, set }: { user: UserPayload | null; query: any; set: any }) => {
    if (!checkPermission(user, 'view_action_logs')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing view_action_logs permission' }
    }
    const tenantId = resolveTenant(user, query?.tenantId)
    const data = await ReportsService.getActionsSnapshot(tenantId)
    return { status: 'success', data }
  })
  .get('/error-occurrences', async ({ user, query, set }: { user: UserPayload | null; query: any; set: any }) => {
    if (!checkPermission(user, 'view_diagnostics') && !checkPermission(user, 'view_crash_center')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing view_diagnostics/view_crash_center permission' }
    }
    const errorMessage = query?.errorMessage
    const url = query?.url
    const tenantId = resolveTenant(user, query?.tenantId)
    const data = await ReportsService.getErrorOccurrences(errorMessage, url, tenantId)
    return { status: 'success', data }
  })
