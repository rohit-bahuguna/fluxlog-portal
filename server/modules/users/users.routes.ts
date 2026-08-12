import { Elysia } from 'elysia'
import { UsersService } from './users.service'
import { authMiddleware } from '../../middleware/auth.middleware'
import { checkRole, checkPermission } from '../../middleware/rbac.middleware'

export const usersRoutes = new Elysia({ prefix: '/api/v1/users' })
  .use(authMiddleware)
  .get('/', async ({ user, set }: any) => {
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
  .post('/', async ({ user, body, set }: any) => {
    if (!checkPermission(user, 'manage_users')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing manage_users permission' }
    }
    const { email, role, permissions } = body || {}
    if (!email || !role) {
      set.status = 400
      return { status: 'error', message: 'Email and role are required' }
    }
    try {
      const newUser = await UsersService.createUser(email, role, user.id, permissions)
      return { status: 'success', data: newUser }
    } catch (err: any) {
      set.status = 400
      return { status: 'error', message: err.message }
    }
  })
  .patch('/:id', async ({ user, params, body, set }: any) => {
    if (!checkPermission(user, 'manage_users')) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Missing manage_users permission' }
    }
    const id = Number(params.id)
    const { email, role, isActive, password, permissions } = body || {}
    if (password && password.trim() !== '') {
      const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/
      if (!passwordRegex.test(password.trim())) {
        set.status = 400
        return { status: 'error', message: 'Password must be at least 8 characters long and contain at least one uppercase, lowercase, number, and special character.' }
      }
    }
    try {
      await UsersService.updateUser(id, email, role, isActive, password, permissions)
      return { status: 'success', message: 'User updated successfully' }
    } catch (err: any) {
      set.status = 400
      return { status: 'error', message: err.message }
    }
  })
  .delete('/:id', async ({ user, params, set }: any) => {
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
      await UsersService.deleteUser(id)
      return { status: 'success', message: 'User deleted successfully' }
    } catch (err: any) {
      set.status = 400
      return { status: 'error', message: err.message }
    }
  })
