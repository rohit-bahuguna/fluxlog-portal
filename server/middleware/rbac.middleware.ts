import type { UserPayload } from './auth.middleware'

export function checkRole(user: UserPayload | null, allowedRoles: Array<'ADMIN' | 'DEVELOPER' | 'TESTER'>): boolean {
  if (!user) return false
  return allowedRoles.includes(user.role)
}

export function checkPermission(user: UserPayload | null, requiredPermission: string): boolean {
  if (!user) return false
  const perms = Array.isArray(user.permissions) ? user.permissions : []
  if (requiredPermission === 'view_passwords') {
    return perms.includes(requiredPermission)
  }
  if (user.role === 'ADMIN') return true
  return perms.includes(requiredPermission)
}
