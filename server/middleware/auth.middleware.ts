import jwt from 'jsonwebtoken'

const JWT_SECRET = process.env.JWT_SECRET || 'default-jwt-secret-key-change-in-production'

export interface UserPayload {
  id: number
  email: string
  role: 'ADMIN' | 'DEVELOPER' | 'TESTER'
  permissions?: string[]
}

export function generateToken(payload: UserPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '24h' })
}

export function verifyToken(token: string): UserPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET) as UserPayload
  } catch (err) {
    return null
  }
}

export const authMiddleware = (app: any) =>
  app.derive(({ headers, cookie }: any) => {
    // 1. Check secure HttpOnly Cookie first
    let token = cookie?.portal_token?.value

    // 2. Fallback to Bearer token inside Authorization Header
    if (!token) {
      const authHeader = headers['authorization']
      if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.substring(7)
      }
    }

    if (!token) {
      return { user: null }
    }

    const user = verifyToken(token)
    return { user }
  })
