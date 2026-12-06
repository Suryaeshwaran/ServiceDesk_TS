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
  Attachment,
} from '../types/ticket'

import { ApiError , request } from './client'


export function identifyEmployee(
  employeeId: string,
  fullName: string | null,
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

export function getTicketAttachments(
  employeeId: string,
  ticketNumber: string,
): Promise<Attachment[]> {
  return request<Attachment[]>(
    `/api/employee/tickets/${encodeURIComponent(ticketNumber)}/attachments`,
    { headers: { 'X-Employee-ID': employeeId } },
  )
}

export function uploadTicketAttachment(
  employeeId: string,
  ticketNumber: string,
  file: File,
): Promise<Attachment> {
  const form = new FormData()
  form.append('file', file)

  return request<Attachment>(
    `/api/employee/tickets/${encodeURIComponent(ticketNumber)}/attachments`,
    {
      method: 'POST',
      headers: { 'X-Employee-ID': employeeId },
      body: form,
    },
  )
}

// A plain link cannot send the X-Employee-ID header, so fetch the file and
// hand it to the browser as a download.
export async function downloadTicketAttachment(
  employeeId: string,
  ticketNumber: string,
  attachment: Attachment,
): Promise<void> {
  const response = await fetch(
    `/api/employee/tickets/${encodeURIComponent(ticketNumber)}/attachments/${attachment.id}/download`,
    { headers: { 'X-Employee-ID': employeeId } },
  )
  if (!response.ok) {
    throw new ApiError(response.status, 'Unable to download this file.')
  }

  const url = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = attachment.original_filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function deleteTicketAttachment(
  employeeId: string,
  ticketNumber: string,
  attachmentId: number,
): Promise<void> {
  return request<void>(
    `/api/employee/tickets/${encodeURIComponent(ticketNumber)}/attachments/${attachmentId}`,
    { method: 'DELETE', headers: { 'X-Employee-ID': employeeId } },
  )
}