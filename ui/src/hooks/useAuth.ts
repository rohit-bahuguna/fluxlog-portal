import { useState, useEffect } from 'preact/hooks'
import { apiRequest } from '../api/client'

export interface User {
  id: number
  email: string
  role: 'ADMIN' | 'DEVELOPER' | 'TESTER'
  permissions?: string[]
  mustChangePassword?: boolean
}

export function useAuth() {
  const [user, setUser] = useState<User | null>(() => {
    const saved = localStorage.getItem('portal_user')
    if (!saved) return null
    // C19: a corrupt profile must never crash the app at boot.
    try {
      const parsed = JSON.parse(saved)
      return parsed && typeof parsed === 'object' ? parsed : null
    } catch {
      localStorage.removeItem('portal_user')
      return null
    }
  })
  const [loading, setLoading] = useState<boolean>(true)

  useEffect(() => {
    // Check user auth status on app bootstrap
    apiRequest<User>('/auth/me')
      .then((data) => {
        setUser(data)
        localStorage.setItem('portal_user', JSON.stringify(data))
      })
      .catch(() => {
        setUser(null)
        localStorage.removeItem('portal_user')
      })
      .finally(() => setLoading(false))
  }, [])

  const login = async (email: string, password: string) => {
    const res = await apiRequest<{ user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    localStorage.setItem('portal_user', JSON.stringify(res.user))
    setUser(res.user)
    return res.user
  }

  const logout = async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' })
    } catch {
      // ignore logout errors
    } finally {
      localStorage.removeItem('portal_user')
      setUser(null)
      sessionStorage.setItem('pending_toast', JSON.stringify({ message: 'Successfully signed out.', type: 'info' }))
      window.location.href = '/login'
    }
  }

  const hasPermission = (permissionKey: string): boolean => {
    if (!user) return false
    const perms = Array.isArray(user.permissions) ? user.permissions : []
    if (permissionKey === 'view_passwords') {
      return perms.includes(permissionKey)
    }
    if (user.role === 'ADMIN') return true
    return perms.includes(permissionKey)
  }

  return { user, loading, login, logout, hasPermission }
}
