import jwt from 'jsonwebtoken'

const JWT_SECRET = process.env.JWT_SECRET || 'qbh-default-jwt-secret-key-change-in-production'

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
  app.derive(({ headers, set }: any) => {
    const authHeader = headers['authorization']
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return { user: null }
    }
    const token = authHeader.substring(7)
    const user = verifyToken(token)
    return { user }
  })
