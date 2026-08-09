const API_BASE = 'http://localhost:4000/api/v1'

export async function apiRequest<T = any>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = sessionStorage.getItem('portal_token')
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  })

  const json = await response.json()

  if (!response.ok) {
    if (response.status === 401) {
      sessionStorage.removeItem('portal_token')
      sessionStorage.removeItem('portal_user')
      if (window.location.pathname !== '/login') {
        window.location.href = '/login'
      }
    }
    throw new Error(json.message || 'API request failed')
  }

  return json.data !== undefined ? json.data : json
}
