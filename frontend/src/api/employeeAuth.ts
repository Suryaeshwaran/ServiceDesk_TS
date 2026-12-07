import type { EmployeeMe } from '../types/employee'
import { request } from './client'

export { ApiError } from './client'

export function loginEmployee(employeeId: string, password: string): Promise<EmployeeMe> {
  return request<EmployeeMe>('/api/employee/auth/login', {
    method: 'POST',
    body: JSON.stringify({ employee_id: employeeId, password }),
  })
}

export function getCurrentEmployee(): Promise<EmployeeMe> {
  return request<EmployeeMe>('/api/employee/auth/me')
}

export function logoutEmployee(): Promise<void> {
  return request<void>('/api/employee/auth/logout', { method: 'POST' })
}

export function changeEmployeePassword(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  return request<void>('/api/employee/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({
      current_password: currentPassword,
      new_password: newPassword,
    }),
  })
}
