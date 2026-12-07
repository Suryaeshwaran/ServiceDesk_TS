import type {
  AdminEmployeeItem,
  EmployeeImportResult,
} from '../types/admin'
import { request } from './client'

const EMPLOYEES = '/api/admin/employees'

export function getEmployees(query: string): Promise<AdminEmployeeItem[]> {
  return request<AdminEmployeeItem[]>(`${EMPLOYEES}${query ? `?${query}` : ''}`)
}

export function createEmployee(
  employeeId: string,
  fullName: string,
  password: string,
): Promise<AdminEmployeeItem> {
  return request<AdminEmployeeItem>(EMPLOYEES, {
    method: 'POST',
    body: JSON.stringify({ employee_id: employeeId, full_name: fullName, password }),
  })
}

// dryRun=true only checks the file; nothing is saved
export function importEmployees(file: File, dryRun: boolean): Promise<EmployeeImportResult> {
  const form = new FormData()
  form.append('file', file)

  return request<EmployeeImportResult>(
    `${EMPLOYEES}/import${dryRun ? '?dry_run=true' : ''}`,
    { method: 'POST', body: form },
  )
}

export function renameEmployee(id: number, fullName: string): Promise<AdminEmployeeItem> {
  return request<AdminEmployeeItem>(`${EMPLOYEES}/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ full_name: fullName }),
  })
}

export function resetEmployeePassword(id: number, newPassword: string): Promise<void> {
  return request<void>(`${EMPLOYEES}/${id}/reset-password`, {
    method: 'POST',
    body: JSON.stringify({ new_password: newPassword }),
  })
}

export function deactivateEmployee(id: number): Promise<AdminEmployeeItem> {
  return request<AdminEmployeeItem>(`${EMPLOYEES}/${id}/deactivate`, { method: 'POST' })
}

export function activateEmployee(id: number): Promise<AdminEmployeeItem> {
  return request<AdminEmployeeItem>(`${EMPLOYEES}/${id}/activate`, { method: 'POST' })
}
