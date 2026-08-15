import { Elysia } from 'elysia'
import { UsersService } from './users.service'
import { authMiddleware, type UserPayload } from '../../middleware/auth.middleware'
import { checkPermission } from '../../middleware/rbac.middleware'

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/

export const usersRoutes = new Elysia({ prefix: '/api/v1/users' })
  .use(authMiddleware)
  .get('/', async ({ user, set }: { user: UserPayload | null; set: any }) => {
    if (!user) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    const users = await UsersService.listUsers()
    if (checkPermission(user, 'manage_users')) {
      return { status: 'success', data: users }
    }
    // Redact user details for non-admin team members to populate assignee list
    const redacted = users
      .filter((u: any) => u.is_active)
      .map((u: any) => ({
        id: u.id,
        email: u.email,
      }))
    return { status: 'success', data: redacted }
  })
  .post('/', async ({ user, body, set }: { user: UserPayload | null; body: any; set: any }) => {
    if (!user) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    if (!checkPermission(user, 'manage_users')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing manage_users permission' }
    }
    const { email, role, permissions, tenantId } = body || {}
    if (!email || !role) {
      set.status = 400
      return { status: 'error', message: 'Email and role are required' }
    }
    // S6: only an ADMIN may create users with the ADMIN role.
    if (role === 'ADMIN' && user.role !== 'ADMIN') {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Only administrators can create admin users' }
    }
    try {
      const newUser = await UsersService.createUser(email, role, user.id, permissions, tenantId)
      return { status: 'success', data: newUser }
    } catch (err: any) {
      console.error('[users] create error:', err?.message || err)
      set.status = 400
      return { status: 'error', message: 'Failed to create user' }
    }
  })
  .patch('/:id', async ({ user, params, body, set }: { user: UserPayload | null; params: any; body: any; set: any }) => {
    if (!user) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    if (!checkPermission(user, 'manage_users')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing manage_users permission' }
    }
    const id = Number(params.id)
    const { email, role, isActive, password, permissions, tenantId } = body || {}

    if (password && password.trim() !== '') {
      if (!PASSWORD_REGEX.test(password.trim())) {
        set.status = 400
        return { status: 'error', message: 'Password must be at least 8 characters long and contain at least one uppercase, lowercase, number, and special character.' }
      }
    }

    try {
      const target = await UsersService.getUserById(id)
      if (!target) {
        set.status = 404
        return { status: 'error', message: 'User not found' }
      }

      // S6: only an ADMIN may modify another ADMIN, or promote to ADMIN.
      if (target.role === 'ADMIN' && user.role !== 'ADMIN') {
        set.status = 403
        return { status: 'error', message: 'Forbidden: Only administrators can modify administrator accounts' }
      }
      if (role === 'ADMIN' && target.role !== 'ADMIN' && user.role !== 'ADMIN') {
        set.status = 403
        return { status: 'error', message: 'Forbidden: Only administrators can grant the ADMIN role' }
      }

      // S6: never demote/deactivate the last active administrator.
      const becomesNonAdmin =
        target.role === 'ADMIN' &&
        ((role !== undefined && role !== 'ADMIN') ||
          (isActive !== undefined && isActive === false))
      if (becomesNonAdmin) {
        const activeAdmins = await UsersService.countActiveAdmins()
        if (activeAdmins <= 1) {
          set.status = 400
          return { status: 'error', message: 'Cannot demote or deactivate the last active administrator' }
        }
      }

      await UsersService.updateUser(id, email, role, isActive, password, permissions, tenantId)
      return { status: 'success', message: 'User updated successfully' }
    } catch (err: any) {
      console.error('[users] update error:', err?.message || err)
      set.status = 400
      return { status: 'error', message: 'Failed to update user' }
    }
  })
  .delete('/:id', async ({ user, params, set }: { user: UserPayload | null; params: any; set: any }) => {
    if (!user) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    if (!checkPermission(user, 'manage_users')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing manage_users permission' }
    }
    const id = Number(params.id)
    if (id === user.id) {
      set.status = 400
      return { status: 'error', message: 'Cannot delete your own active administrator account' }
    }

    try {
      const target = await UsersService.getUserById(id)
      if (!target) {
        set.status = 404
        return { status: 'error', message: 'User not found' }
      }
      // S6: only an ADMIN may delete an ADMIN; never delete the last active admin.
      if (target.role === 'ADMIN' && user.role !== 'ADMIN') {
        set.status = 403
        return { status: 'error', message: 'Forbidden: Only administrators can delete administrator accounts' }
      }
      if (target.role === 'ADMIN') {
        const activeAdmins = await UsersService.countActiveAdmins()
        if (activeAdmins <= 1) {
          set.status = 400
          return { status: 'error', message: 'Cannot delete the last active administrator' }
        }
      }

      await UsersService.deleteUser(id)
      return { status: 'success', message: 'User deleted successfully' }
    } catch (err: any) {
      console.error('[users] delete error:', err?.message || err)
      set.status = 400
      return { status: 'error', message: 'Failed to delete user' }
    }
  })
