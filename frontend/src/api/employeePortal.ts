import { request } from './client'
import type { EmployeeIdentifyResult, EmployeeIdentity } from '../types/employee'

export function identifyEmployee(
  employeeId: string,
  fullName: string,
): Promise<EmployeeIdentifyResult> {
  return request<EmployeeIdentifyResult>('/api/employee/identify', {
    method: 'POST',
    body: JSON.stringify({ employee_id: employeeId, full_name: fullName }),
  })
}
export function correctEmployeeName(
  employeeId: string,
  fullName: string,
): Promise<EmployeeIdentity> {
  return request<EmployeeIdentity>('/api/employee/correct-name', {
    method: 'POST',
    body: JSON.stringify({ employee_id: employeeId, full_name: fullName }),
  })
}
