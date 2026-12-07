import type {
  Category,
  TicketCreated,
  TicketCreateInput,
  TicketSummary,
  TicketDetail,
  TicketComment,
  Attachment,
} from '../types/ticket'

import { ApiError, request } from './client'

// All calls below use the employee session cookie. No employee ID is sent;
// the server decides whose tickets these are.

export function getCategories(): Promise<Category[]> {
  return request<Category[]>('/api/employee/categories')
}

export function submitTicket(input: TicketCreateInput): Promise<TicketCreated> {
  return request<TicketCreated>('/api/employee/tickets', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function getMyTickets(): Promise<TicketSummary[]> {
  return request<TicketSummary[]>('/api/employee/tickets')
}

export function getMyTicket(ticketNumber: string): Promise<TicketDetail> {
  return request<TicketDetail>(
    `/api/employee/tickets/${encodeURIComponent(ticketNumber)}`,
  )
}

export function getTicketComments(ticketNumber: string): Promise<TicketComment[]> {
  return request<TicketComment[]>(
    `/api/employee/tickets/${encodeURIComponent(ticketNumber)}/comments`,
  )
}

export function addTicketComment(
  ticketNumber: string,
  comment: string,
): Promise<TicketComment> {
  return request<TicketComment>(
    `/api/employee/tickets/${encodeURIComponent(ticketNumber)}/comments`,
    {
      method: 'POST',
      body: JSON.stringify({ comment }),
    },
  )
}

export function getTicketAttachments(ticketNumber: string): Promise<Attachment[]> {
  return request<Attachment[]>(
    `/api/employee/tickets/${encodeURIComponent(ticketNumber)}/attachments`,
  )
}

export function uploadTicketAttachment(
  ticketNumber: string,
  file: File,
): Promise<Attachment> {
  const form = new FormData()
  form.append('file', file)

  return request<Attachment>(
    `/api/employee/tickets/${encodeURIComponent(ticketNumber)}/attachments`,
    {
      method: 'POST',
      body: form,
    },
  )
}

// A plain link cannot send the CSRF header, so fetch the file and hand it to
// the browser as a download. The session cookie is sent automatically.
export async function downloadTicketAttachment(
  ticketNumber: string,
  attachment: Attachment,
): Promise<void> {
  const response = await fetch(
    `/api/employee/tickets/${encodeURIComponent(ticketNumber)}/attachments/${attachment.id}/download`,
    { credentials: 'include' },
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
  ticketNumber: string,
  attachmentId: number,
): Promise<void> {
  return request<void>(
    `/api/employee/tickets/${encodeURIComponent(ticketNumber)}/attachments/${attachmentId}`,
    { method: 'DELETE' },
  )
}
