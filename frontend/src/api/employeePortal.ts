import type {
  EmployeeIdentifyResult,
  EmployeeIdentity,
} from '../types/employee'
import type {
  Category,
  TicketCreated,
  TicketCreateInput,
  TicketSummary,
} from '../types/ticket'

import { request } from './client'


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

export function getCategories(): Promise<Category[]> {
  return request<Category[]>('/api/employee/categories')
}

export function submitTicket(input: TicketCreateInput): Promise<TicketCreated> {
  return request<TicketCreated>('/api/employee/tickets', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function getMyTickets(employeeId: string): Promise<TicketSummary[]> {
  return request<TicketSummary[]>('/api/employee/tickets', {
    headers: { 'X-Employee-ID': employeeId },
  })
}