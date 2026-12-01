import type { AdminPublic } from '../types/admin'

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })

  if (!response.ok) {
    let detail = 'Request failed'
    try {
      const body = await response.json()
      if (typeof body.detail === 'string') {
        detail = body.detail
      }
    } catch {
      // response had no JSON body; keep the generic message
    }
    throw new ApiError(response.status, detail)
  }
    if (response.status === 204) {
    return undefined as T
  }

  return response.json() as Promise<T>
}

export function login(adminId: string, password: string): Promise<AdminPublic> {
  return request<AdminPublic>('/api/admin/auth/login', {
    method: 'POST',
    body: JSON.stringify({ admin_id: adminId, password }),
  })
}

export function getCurrentAdmin(): Promise<AdminPublic> {
  return request<AdminPublic>('/api/admin/auth/me')
}

export function logout(): Promise<void> {
  return request<void>('/api/admin/auth/logout', { method: 'POST' })
}