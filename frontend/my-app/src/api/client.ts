const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/+$/, '')
const authExpiredEvent = 'recruitment:auth-expired'

export class ApiError extends Error {
  public readonly status: number
  public readonly code?: string
  public readonly details?: unknown

  constructor(
    message: string,
    status: number,
    code?: string,
    details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export function notifyAuthenticationExpired() {
  window.dispatchEvent(new Event(authExpiredEvent))
}

export function onAuthenticationExpired(callback: () => void) {
  window.addEventListener(authExpiredEvent, callback)
  return () => window.removeEventListener(authExpiredEvent, callback)
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers)
  const token = sessionStorage.getItem('accessToken')

  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  let response: Response
  try {
    response = await fetch(`${apiBaseUrl}${path}`, { ...options, headers })
  } catch {
    throw new ApiError('Unable to connect to the server. Check your connection and try again.', 0)
  }

  if (response.status === 401 && !path.startsWith('/auth/')) {
    notifyAuthenticationExpired()
  }

  if (!response.ok) {
    const body = await response.json().catch(() => null) as
      | { error?: { code?: string; message?: string; details?: unknown } }
      | null
    throw new ApiError(
      body?.error?.message ?? `Request failed (${response.status})`,
      response.status,
      body?.error?.code,
      body?.error?.details,
    )
  }

  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}
