import type {
  AdminAccountItem,
  AdminAttachment,
  AdminComment,
  AdminLookups,
  AdminTicketDetail,
  AdminTicketPage,
  AuditFilterOptions,
  AuditLogPage,
  CategoryAdminItem,
  DashboardStatistics,
  DashboardSummary,
  SummaryReport,
  TicketExportCount,
  WorkloadReport,
} from '../types/admin'
import type { Priority } from '../types/ticket'
import { ApiError, request } from './client'

const TICKETS = '/api/admin/tickets'

function ticketPath(ticketNumber: string): string {
  return `${TICKETS}/${encodeURIComponent(ticketNumber)}`
}

export function getDashboard(): Promise<DashboardSummary> {
  return request<DashboardSummary>('/api/admin/dashboard')
}

export function getLookups(): Promise<AdminLookups> {
  return request<AdminLookups>('/api/admin/lookups')
}

// `query` is the URL query string, for example "status=Open&assignee=me"
export function getTickets(query: string): Promise<AdminTicketPage> {
  return request<AdminTicketPage>(`${TICKETS}${query ? `?${query}` : ''}`)
}

export function getTicket(ticketNumber: string): Promise<AdminTicketDetail> {
  return request<AdminTicketDetail>(ticketPath(ticketNumber))
}

export function assignTicket(
  ticketNumber: string,
  adminId: number | null,
): Promise<AdminTicketDetail> {
  return request<AdminTicketDetail>(`${ticketPath(ticketNumber)}/assignment`, {
    method: 'PATCH',
    body: JSON.stringify({ assigned_admin_id: adminId }),
  })
}

export function changePriority(
  ticketNumber: string,
  priority: Priority,
): Promise<AdminTicketDetail> {
  return request<AdminTicketDetail>(`${ticketPath(ticketNumber)}/priority`, {
    method: 'PATCH',
    body: JSON.stringify({ priority }),
  })
}

export function changeStatus(
  ticketNumber: string,
  status: string,
  resolutionNotes?: string,
): Promise<AdminTicketDetail> {
  return request<AdminTicketDetail>(`${ticketPath(ticketNumber)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status, resolution_notes: resolutionNotes ?? null }),
  })
}

export function getTicketComments(ticketNumber: string): Promise<AdminComment[]> {
  return request<AdminComment[]>(`${ticketPath(ticketNumber)}/comments`)
}

export function addTicketComment(
  ticketNumber: string,
  comment: string,
): Promise<AdminComment> {
  return request<AdminComment>(`${ticketPath(ticketNumber)}/comments`, {
    method: 'POST',
    body: JSON.stringify({ comment }),
  })
}

export function getTicketAttachments(
  ticketNumber: string,
): Promise<AdminAttachment[]> {
  return request<AdminAttachment[]>(`${ticketPath(ticketNumber)}/attachments`)
}

export function uploadTicketAttachment(
  ticketNumber: string,
  file: File,
): Promise<AdminAttachment> {
  const form = new FormData()
  form.append('file', file)

  return request<AdminAttachment>(`${ticketPath(ticketNumber)}/attachments`, {
    method: 'POST',
    body: form,
  })
}

export function deleteTicketAttachment(
  ticketNumber: string,
  attachmentId: number,
): Promise<void> {
  return request<void>(
    `${ticketPath(ticketNumber)}/attachments/${attachmentId}`,
    { method: 'DELETE' },
  )
}

// Fetched (not a plain link) so that errors such as an expired session can be
// shown in the page instead of replacing it with a JSON error.
export async function downloadTicketAttachment(
  ticketNumber: string,
  attachment: AdminAttachment,
): Promise<void> {
  const response = await fetch(
    `${ticketPath(ticketNumber)}/attachments/${attachment.id}/download`,
    { credentials: 'include' },
  )

  if (!response.ok) {
    let detail = 'Unable to download this file.'
    try {
      const body = await response.json()
      if (typeof body.detail === 'string') detail = body.detail
    } catch {
      // no JSON body; keep the generic message
    }
    throw new ApiError(response.status, detail)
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

// `query` is the URL query string, for example "action=login_failed&page=2"
export function getAuditLogs(query: string): Promise<AuditLogPage> {
  return request<AuditLogPage>(`/api/admin/audit${query ? `?${query}` : ''}`)
}

export function getAuditFilters(): Promise<AuditFilterOptions> {
  return request<AuditFilterOptions>('/api/admin/audit/filters')
}

const CATEGORIES = '/api/admin/categories'

export function getCategories(): Promise<CategoryAdminItem[]> {
  return request<CategoryAdminItem[]>(CATEGORIES)
}

export function createCategory(
  name: string,
  description: string,
): Promise<CategoryAdminItem> {
  return request<CategoryAdminItem>(CATEGORIES, {
    method: 'POST',
    body: JSON.stringify({ name, description: description || null }),
  })
}

// Only the fields that changed are sent; description null clears it
export function updateCategory(
  id: number,
  changes: { name?: string; description?: string | null },
): Promise<CategoryAdminItem> {
  return request<CategoryAdminItem>(`${CATEGORIES}/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(changes),
  })
}

export function deactivateCategory(id: number): Promise<CategoryAdminItem> {
  return request<CategoryAdminItem>(`${CATEGORIES}/${id}/deactivate`, {
    method: 'POST',
  })
}

export function reactivateCategory(id: number): Promise<CategoryAdminItem> {
  return request<CategoryAdminItem>(`${CATEGORIES}/${id}/reactivate`, {
    method: 'POST',
  })
}

const ADMINS = '/api/admin/admins'

export function getAdmins(): Promise<AdminAccountItem[]> {
  return request<AdminAccountItem[]>(ADMINS)
}

export function createAdminAccount(
  adminId: string,
  fullName: string,
  password: string,
): Promise<AdminAccountItem> {
  return request<AdminAccountItem>(ADMINS, {
    method: 'POST',
    body: JSON.stringify({ admin_id: adminId, full_name: fullName, password }),
  })
}

export function renameAdmin(id: number, fullName: string): Promise<AdminAccountItem> {
  return request<AdminAccountItem>(`${ADMINS}/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ full_name: fullName }),
  })
}

export function deactivateAdmin(id: number): Promise<AdminAccountItem> {
  return request<AdminAccountItem>(`${ADMINS}/${id}/deactivate`, { method: 'POST' })
}

export function reactivateAdmin(id: number): Promise<AdminAccountItem> {
  return request<AdminAccountItem>(`${ADMINS}/${id}/reactivate`, { method: 'POST' })
}

export function resetAdminPassword(id: number, newPassword: string): Promise<void> {
  return request<void>(`${ADMINS}/${id}/reset-password`, {
    method: 'POST',
    body: JSON.stringify({ new_password: newPassword }),
  })
}

export function changeOwnPassword(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  return request<void>(`${ADMINS}/me/password`, {
    method: 'POST',
    body: JSON.stringify({
      current_password: currentPassword,
      new_password: newPassword,
    }),
  })
}

export function getStatistics(days: number): Promise<DashboardStatistics> {
  return request<DashboardStatistics>(`/api/admin/dashboard/statistics?days=${days}`)
}

const REPORTS = '/api/admin/reports'

// `query` is a URL query string such as "date_from=2026-12-01&date_to=2026-12-05"
function withQuery(path: string, query: string): string {
  return query ? `${path}?${query}` : path
}

export function getSummaryReport(query: string): Promise<SummaryReport> {
  return request<SummaryReport>(withQuery(`${REPORTS}/summary`, query))
}

export function getWorkloadReport(query: string): Promise<WorkloadReport> {
  return request<WorkloadReport>(withQuery(`${REPORTS}/workload`, query))
}

export function getTicketExportCount(query: string): Promise<TicketExportCount> {
  return request<TicketExportCount>(withQuery(`${REPORTS}/tickets/count`, query))
}

// Fetched (not a plain link) so that errors such as "too many tickets" or an
// expired session can be shown in the page instead of replacing it.
export async function downloadReport(file: string, query: string): Promise<void> {
  const response = await fetch(withQuery(`${REPORTS}/${file}`, query), {
    credentials: 'include',
  })

  if (!response.ok) {
    let detail = 'Unable to download the report.'
    try {
      const body = await response.json()
      if (typeof body.detail === 'string') detail = body.detail
    } catch {
      // no JSON body; keep the generic message
    }
    throw new ApiError(response.status, detail)
  }

  const disposition = response.headers.get('content-disposition') ?? ''
  const match = /filename="([^"]+)"/.exec(disposition)

  const url = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = match ? match[1] : file
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}