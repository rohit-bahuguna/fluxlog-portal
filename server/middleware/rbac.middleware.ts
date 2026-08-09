import type { UserPayload } from './auth.middleware'

export function checkRole(user: UserPayload | null, allowedRoles: Array<'ADMIN' | 'DEVELOPER' | 'TESTER'>): boolean {
  if (!user) return false
  return allowedRoles.includes(user.role)
}

export function checkPermission(user: UserPayload | null, requiredPermission: string): boolean {
  if (!user) return false
  if (user.role === 'ADMIN') return true
  const perms = Array.isArray(user.permissions) ? user.permissions : []
  return perms.includes(requiredPermission)
}
