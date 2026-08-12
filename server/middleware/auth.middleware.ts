import jwt from 'jsonwebtoken'

const isProduction = process.env.NODE_ENV === 'production'
const envSecret = process.env.JWT_SECRET

// Fail fast in production: a missing JWT_SECRET would make every token forgeable.
if (!envSecret) {
  if (isProduction) {
    throw new Error('JWT_SECRET environment variable is required in production')
  }
  console.warn('[auth] WARNING: JWT_SECRET is not set. Using an insecure dev-only secret. Never run this in production.')
}

const JWT_SECRET = envSecret || 'dev-only-insecure-secret-do-not-use-in-production'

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
