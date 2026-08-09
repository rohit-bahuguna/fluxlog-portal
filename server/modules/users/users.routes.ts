import { Elysia } from 'elysia'
import { UsersService } from './users.service'
import { authMiddleware } from '../../middleware/auth.middleware'
import { checkRole } from '../../middleware/rbac.middleware'

export const usersRoutes = new Elysia({ prefix: '/api/v1/users' })
  .use(authMiddleware)
  .get('/', async ({ user, set }: any) => {
    if (!checkRole(user, ['ADMIN'])) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Admin access required' }
    }
    const users = await UsersService.listUsers()
    return { status: 'success', data: users }
  })
  .post('/', async ({ user, body, set }: any) => {
    if (!checkRole(user, ['ADMIN'])) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Admin access required' }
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
    if (!checkRole(user, ['ADMIN'])) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Admin access required' }
    }
    const id = Number(params.id)
    const { email, role, isActive, password, permissions } = body || {}
    try {
      await UsersService.updateUser(id, email, role, isActive, password, permissions)
      return { status: 'success', message: 'User updated successfully' }
    } catch (err: any) {
      set.status = 400
      return { status: 'error', message: err.message }
    }
  })
  .delete('/:id', async ({ user, params, set }: any) => {
    if (!checkRole(user, ['ADMIN'])) {
      set.status = 403
      return { status: 'error', message: 'Forbidden: Admin access required' }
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
