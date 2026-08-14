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

  // C20: never call response.json() on a non-JSON body (HTML proxy error, etc.).
  const contentType = response.headers.get('content-type') || ''
  const isJson = contentType.toLowerCase().includes('application/json')

  if (!response.ok) {
    if (isJson) {
      const json = await response.json().catch(() => null)
      throw new Error(json?.message || `API request failed (${response.status})`)
    }
    throw new Error(`API request failed (${response.status})`)
  }

  if (!isJson) return null as T

  const json = await response.json().catch(() => null)
  return json?.data !== undefined ? json.data : json
}
