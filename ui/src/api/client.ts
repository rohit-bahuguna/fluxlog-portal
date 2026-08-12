const API_BASE = import.meta.env.VITE_API_BASE || '/api/v1'

export async function apiRequest<T = any>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  }

  // Determine target URL dynamically
  const targetUrl = API_BASE.startsWith('http')
    ? `${API_BASE}${endpoint}`
    : `${window.location.origin}${API_BASE}${endpoint}`

  const response = await fetch(targetUrl, {
    ...options,
    headers,
    credentials: 'include', // Automatically send cookies for local dev ports
  })

  // Handle logout on 401 Unauthorized
  if (response.status === 401) {
    localStorage.removeItem('portal_user')
    if (window.location.pathname !== '/login') {
      window.location.assign('/login')
    }
    throw new Error('Unauthorized')
  }

  const json = await response.json()

  if (!response.ok) {
    throw new Error(json.message || 'API request failed')
  }

  return json.data !== undefined ? json.data : json
}
