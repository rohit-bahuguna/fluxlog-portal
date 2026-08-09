import { Elysia, t } from 'elysia'
import { AuthService } from './auth.service'
import { authMiddleware } from '../../middleware/auth.middleware'

export const authRoutes = new Elysia({ prefix: '/api/v1/auth' })
  .use(authMiddleware)
  .post(
    '/login',
    async ({ body, set }: any) => {
      try {
        const { email, password } = body || {}
        if (!email || !password) {
          set.status = 400
          return { status: 'error', message: 'Email and password are required' }
        }
        const result = await AuthService.login(email, password)
        set.status = 200
        return { status: 'success', data: result }
      } catch (err: any) {
        set.status = 401
        return { status: 'error', message: err.message || 'Authentication failed' }
      }
    }
  )
  .get('/me', ({ user, set }: any) => {
    if (!user) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    return { status: 'success', data: user }
  })
