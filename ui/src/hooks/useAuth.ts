import { useState, useEffect } from 'preact/hooks'
import { apiRequest } from '../api/client'

export interface User {
  id: number
  email: string
  role: 'ADMIN' | 'DEVELOPER' | 'TESTER'
  permissions?: string[]
}

export function useAuth() {
  const [user, setUser] = useState<User | null>(() => {
    const saved = sessionStorage.getItem('portal_user')
    return saved ? JSON.parse(saved) : null
  })
  const [loading, setLoading] = useState<boolean>(true)

  useEffect(() => {
    const token = sessionStorage.getItem('portal_token')
    if (!token) {
      setUser(null)
      setLoading(false)
      return
    }

    apiRequest<User>('/auth/me')
      .then((data) => {
        setUser(data)
        sessionStorage.setItem('portal_user', JSON.stringify(data))
      })
      .catch(() => {
        setUser(null)
        sessionStorage.removeItem('portal_token')
        sessionStorage.removeItem('portal_user')
      })
      .finally(() => setLoading(false))
  }, [])

  const login = async (email: string, password: string) => {
    const res = await apiRequest<{ token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    sessionStorage.setItem('portal_token', res.token)
    sessionStorage.setItem('portal_user', JSON.stringify(res.user))
    setUser(res.user)
    return res.user
  }

  const logout = () => {
    sessionStorage.removeItem('portal_token')
    sessionStorage.removeItem('portal_user')
    setUser(null)
    window.location.href = '/login'
  }

  const hasPermission = (permissionKey: string): boolean => {
    if (!user) return false
    if (user.role === 'ADMIN') return true
    const perms = Array.isArray(user.permissions) ? user.permissions : []
    return perms.includes(permissionKey)
  }

  return { user, loading, login, logout, hasPermission }
}
