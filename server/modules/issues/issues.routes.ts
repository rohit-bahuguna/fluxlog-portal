import { Elysia, t } from 'elysia'
import { IssuesService } from './issues.service'
import { authMiddleware, type UserPayload } from '../../middleware/auth.middleware'
import { checkRole, checkPermission, resolveTenant } from '../../middleware/rbac.middleware'

export const issuesRoutes = new Elysia({ prefix: '/api/v1/issues' })
  .use(authMiddleware)

  /**
   * GET /api/v1/issues
   * List tickets with filters & metrics summary (Available to all logged in users with view access)
   */
  .get('/', async ({ user, query, set }: { user: UserPayload | null; query: any; set: any }) => {
    if (!checkPermission(user, 'view_issues')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing view_issues permission' }
    }
    const tenantId = resolveTenant(user, query?.tenantId)
    const status = query?.status
    const severity = query?.severity
    const search = query?.search
    const page = Number(query?.page) || 1
    const limit = Number(query?.limit) || 25
    const data = await IssuesService.getIssues(user, tenantId, status, severity, search, page, limit)
    return { status: 'success', data }
  })

  /**
   * POST /api/v1/issues
   * Manually create a ticket from Diagnostic Logs / UI (Requires create_ticket permission)
   */
  .post('/', async ({ user, body, set }: { user: UserPayload | null; body: any; set: any }) => {
    if (!checkPermission(user, 'create_ticket')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing create_ticket permission' }
    }
    const { title, description, tenant_id, route_url, error_key, event_type, severity, status, assigned_to, session_id } = body || {}
    if (!title || !tenant_id) {
      set.status = 400
      return { status: 'error', message: 'Title and tenant_id are required' }
    }

    try {
      const result = await IssuesService.createOrIncrementIssue({
        title,
        description,
        tenant_id,
        route_url,
        error_key,
        event_type: event_type || 'error',
        severity: severity || 'HIGH',
        status: status || 'OPEN',
        assigned_to: assigned_to ? Number(assigned_to) : null,
        created_by: user?.email || 'DEVELOPER',
        session_id,
      })

      return { status: 'success', data: result }
    } catch (err: any) {
      set.status = 500
      return { status: 'error', message: err.message || 'Failed to create issue ticket' }
    }
  })

  /**
   * PATCH /api/v1/issues/:id
   * Update status, severity, or assignment of an issue ticket
   */
  .patch('/:id', async ({ user, params, body, set }: { user: UserPayload | null; params: any; body: any; set: any }) => {
    if (!user) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    const id = Number(params?.id)
    if (isNaN(id)) {
      set.status = 400
      return { status: 'error', message: 'Invalid issue ID' }
    }

    // Retrieve ticket to check assignment
    const ticket = await IssuesService.getIssueOwnership(id)
    if (!ticket) {
      set.status = 404
      return { status: 'error', message: 'Ticket not found' }
    }

    if (user.role !== 'ADMIN' && ticket.assigned_to !== user.id) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: You can only modify tickets assigned to you' }
    }

    const { status, severity, assigned_to, title, description } = body || {}

    if (status && !checkPermission(user, 'change_ticket_status')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing change_ticket_status permission' }
    }

    if (assigned_to !== undefined && !checkPermission(user, 'assign_ticket')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing assign_ticket permission' }
    }

    try {
      const updated = await IssuesService.updateIssue(id, {
        status,
        severity,
        assigned_to,
        title,
        description,
      })

      if (!updated) {
        set.status = 400
        return { status: 'error', message: 'No fields provided for update' }
      }

      return { status: 'success', data: { id, updated: true } }
    } catch (err: any) {
      set.status = 500
      return { status: 'error', message: err.message || 'Failed to update issue ticket' }
    }
  })

  /**
   * DELETE /api/v1/issues/:id
   * Delete an issue ticket (Requires delete_ticket permission)
   */
  .delete('/:id', async ({ user, params, set }: { user: UserPayload | null; params: any; set: any }) => {
    if (!user) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    if (!checkPermission(user, 'delete_ticket')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing delete_ticket permission' }
    }
    const id = Number(params?.id)
    if (isNaN(id)) {
      set.status = 400
      return { status: 'error', message: 'Invalid issue ID' }
    }

    // Retrieve ticket to check assignment
    const ticket = await IssuesService.getIssueOwnership(id)
    if (!ticket) {
      set.status = 404
      return { status: 'error', message: 'Ticket not found' }
    }

    if (user.role !== 'ADMIN' && ticket.assigned_to !== user.id) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: You can only delete tickets assigned to you' }
    }

    try {
      await IssuesService.deleteIssue(id)
      return { status: 'success', data: { id, deleted: true } }
    } catch (err: any) {
      set.status = 500
      return { status: 'error', message: err.message || 'Failed to delete issue ticket' }
    }
  })
