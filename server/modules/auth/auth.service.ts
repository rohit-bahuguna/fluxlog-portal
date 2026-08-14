import bcrypt from 'bcryptjs'
import { eq } from 'drizzle-orm'
import { db } from '../../db/mysql'
import { portalUsers } from '../../db/schema'
import { generateToken, type UserPayload } from '../../middleware/auth.middleware'

export class AuthService {
  static async login(email: string, password: string) {
    const [user] = await db
      .select()
      .from(portalUsers)
      .where(eq(portalUsers.email, email))
      .limit(1)

    // Same generic message for unknown user, deactivated account and bad password
    // to avoid user-enumeration via the login endpoint.
    if (!user || !user.isActive) {
      throw new Error('Invalid email or password')
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash)
    if (!isMatch) {
      throw new Error('Invalid email or password')
    }

    let parsedPerms: string[] = []
    if (user.permissions) {
      try {
        parsedPerms = typeof user.permissions === 'string' ? JSON.parse(user.permissions) : user.permissions
      } catch {
        parsedPerms = []
      }
    }

    const payload: UserPayload = {
      id: user.id,
      email: user.email,
      role: user.role,
      permissions: Array.isArray(parsedPerms) ? parsedPerms : [],
      ver: Number(user.tokenVersion) || 0,
      tenantId: user.tenantId || null,
    }

    const token = generateToken(payload)
    return { token, user: payload }
  }
}
