import type { AdminPublic } from '../types/admin'
import { request } from './client'

export { ApiError } from './client'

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