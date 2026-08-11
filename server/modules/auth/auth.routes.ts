import { Elysia } from 'elysia'
import { AuthService } from './auth.service'
import { authMiddleware } from '../../middleware/auth.middleware'

export const authRoutes = new Elysia({ prefix: '/api/v1/auth' })
  .use(authMiddleware)
  
  // Login route — Sets secure HttpOnly Cookie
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
        
        // Set secure HttpOnly Cookie
        set.cookie = {
          portal_token: {
            value: result.token,
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            path: '/',
            maxAge: 86400, // 24 hours
            sameSite: 'lax',
          }
        }

        set.status = 200
        return { status: 'success', data: { user: result.user } }
      } catch (err: any) {
        set.status = 401
        return { status: 'error', message: err.message || 'Authentication failed' }
      }
    }
  )

  // Logout route — Clears Cookie
  .post('/logout', ({ set }: any) => {
    set.cookie = {
      portal_token: {
        value: '',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 0, // Evict cookie immediately
        sameSite: 'lax',
      }
    }
    return { status: 'success', message: 'Logged out successfully' }
  })

  // Me route — Validates user session
  .get('/me', ({ user, set }: any) => {
    if (!user) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    return { status: 'success', data: user }
  })
