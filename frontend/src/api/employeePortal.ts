import type {
  EmployeeIdentifyResult,
  EmployeeIdentity,
} from '../types/employee'
import type {
  Category,
  TicketCreated,
  TicketCreateInput,
  TicketSummary,
  TicketDetail,
  TicketComment,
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

export function getMyTicket(
  employeeId: string,
  ticketNumber: string,
): Promise<TicketDetail> {
  return request<TicketDetail>(
    `/api/employee/tickets/${encodeURIComponent(ticketNumber)}`,
    { headers: { 'X-Employee-ID': employeeId } },
  )
}

export function getTicketComments(
  employeeId: string,
  ticketNumber: string,
): Promise<TicketComment[]> {
  return request<TicketComment[]>(
    `/api/employee/tickets/${encodeURIComponent(ticketNumber)}/comments`,
    { headers: { 'X-Employee-ID': employeeId } },
  )
}

export function addTicketComment(
  employeeId: string,
  ticketNumber: string,
  comment: string,
): Promise<TicketComment> {
  return request<TicketComment>(
    `/api/employee/tickets/${encodeURIComponent(ticketNumber)}/comments`,
    {
      method: 'POST',
      headers: { 'X-Employee-ID': employeeId },
      body: JSON.stringify({ comment }),
    },
  )
}