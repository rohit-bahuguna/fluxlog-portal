import { Elysia } from 'elysia'
import { AuthService } from './auth.service'
import { authMiddleware, type UserPayload } from '../../middleware/auth.middleware'
import { loginRateLimiter, isJsonContentType } from '../../middleware/rate-limit'

export const authRoutes = new Elysia({ prefix: '/api/v1/auth' })
  .use(authMiddleware)
  
  // Login route — Sets secure HttpOnly Cookie
  .post(
    '/login',
    async ({ body, request, set }: { body: any; request: Request; set: any }) => {
      if (!loginRateLimiter(request)) {
        set.status = 429
        return { status: 'error', message: 'Too many login attempts. Please try again later.' }
      }

      if (!isJsonContentType(request)) {
        set.status = 415
        return { status: 'error', message: 'Content-Type must be application/json' }
      }

      const { email, password } = body || {}
      if (!email || !password) {
        set.status = 400
        return { status: 'error', message: 'Email and password are required' }
      }

      let result
      try {
        result = await AuthService.login(email, password)
      } catch (err: any) {
        // Bad credentials, deactivated account or unknown user — all map to 401
        // (no user-enumeration, distinct from a crashed endpoint).
        if ((err?.message || '').includes('Invalid email or password')) {
          set.status = 401
          return { status: 'error', message: 'Invalid email or password' }
        }
        console.error('Login error:', err?.message || err)
        set.status = 500
        return { status: 'error', message: 'Internal Server Error' }
      }
      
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
    }
  )

  // Logout route — Clears Cookie
  .post('/logout', ({ set }: { set: any }) => {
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
  .get('/me', ({ user, set }: { user: UserPayload | null; set: any }) => {
    if (!user) {
      set.status = 401
      return { status: 'error', message: 'Unauthorized' }
    }
    return { status: 'success', data: user }
  })
