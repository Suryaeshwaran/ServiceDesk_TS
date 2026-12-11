import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyResponse, fakeDownloadPage, jsonResponse, lastCall, mockFetch, textResponse } from '../test/http'
import type { AdminAttachment } from '../types/admin'
import { ApiError as ClientApiError } from './client'
import * as auth from './adminAuth'
import * as employees from './adminEmployees'
import * as portal from './adminPortal'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const attachment: AdminAttachment = {
  id: 9,
  original_filename: 'log.txt',
  content_type: 'text/plain',
  file_size_bytes: 4,
  uploader_type: 'Employee',
  uploader_name: 'Asha',
  uploaded_at: '2026-12-01T00:00:00Z',
}

describe('administrator sign-in calls', () => {
  it('login sends admin_id and password', async () => {
    const fetchMock = mockFetch(jsonResponse({ id: 1 }))
    await auth.login('ADMIN1', 'secret-pass')
    const call = lastCall(fetchMock)
    expect([call.method, call.url]).toEqual(['POST', '/api/admin/auth/login'])
    expect(call.json).toEqual({ admin_id: 'ADMIN1', password: 'secret-pass' })
  })

  it('me and logout', async () => {
    const fetchMock = mockFetch(jsonResponse({}), emptyResponse())
    await auth.getCurrentAdmin()
    expect(lastCall(fetchMock)).toMatchObject({ method: 'GET', url: '/api/admin/auth/me' })
    await auth.logout()
    expect(lastCall(fetchMock)).toMatchObject({ method: 'POST', url: '/api/admin/auth/logout' })
  })

  it('exports the same ApiError class as the client', () => {
    expect(auth.ApiError).toBe(ClientApiError)
  })
})

describe('administrator ticket calls', () => {
  it('reads: dashboard, lookups, ticket list with and without a query', async () => {
    const fetchMock = mockFetch()
    await portal.getDashboard()
    expect(lastCall(fetchMock).url).toBe('/api/admin/dashboard')
    await portal.getLookups()
    expect(lastCall(fetchMock).url).toBe('/api/admin/lookups')
    await portal.getTickets('')
    expect(lastCall(fetchMock).url).toBe('/api/admin/tickets')
    await portal.getTickets('status=Open&assignee=me')
    expect(lastCall(fetchMock).url).toBe('/api/admin/tickets?status=Open&assignee=me')
  })

  it('ticket numbers are escaped in every ticket URL', async () => {
    const fetchMock = mockFetch()
    await portal.getTicket('../x?y#z')
    expect(lastCall(fetchMock).url).toBe('/api/admin/tickets/..%2Fx%3Fy%23z')
    await portal.assignTicket('A/B', 1)
    expect(lastCall(fetchMock).url).toBe('/api/admin/tickets/A%2FB/assignment')
  })

  it('assign sends the admin id, and null to unassign', async () => {
    const fetchMock = mockFetch()
    await portal.assignTicket('TKT-1', 5)
    let call = lastCall(fetchMock)
    expect([call.method, call.url]).toEqual(['PATCH', '/api/admin/tickets/TKT-1/assignment'])
    expect(call.json).toEqual({ assigned_admin_id: 5 })
    await portal.assignTicket('TKT-1', null)
    call = lastCall(fetchMock)
    expect(call.json).toEqual({ assigned_admin_id: null })
  })

  it('priority and status changes', async () => {
    const fetchMock = mockFetch()
    await portal.changePriority('TKT-1', 'High')
    let call = lastCall(fetchMock)
    expect([call.method, call.url]).toEqual(['PATCH', '/api/admin/tickets/TKT-1/priority'])
    expect(call.json).toEqual({ priority: 'High' })

    await portal.changeStatus('TKT-1', 'In Progress')
    call = lastCall(fetchMock)
    expect(call.url).toBe('/api/admin/tickets/TKT-1/status')
    expect(call.json).toEqual({ status: 'In Progress', resolution_notes: null })

    await portal.changeStatus('TKT-1', 'Resolved', 'Replaced toner')
    expect(lastCall(fetchMock).json).toEqual({
      status: 'Resolved',
      resolution_notes: 'Replaced toner',
    })
  })

  it('comments', async () => {
    const fetchMock = mockFetch()
    await portal.getTicketComments('TKT-1')
    expect(lastCall(fetchMock).url).toBe('/api/admin/tickets/TKT-1/comments')
    await portal.addTicketComment('TKT-1', 'On it')
    const call = lastCall(fetchMock)
    expect([call.method, call.json]).toEqual(['POST', { comment: 'On it' }])
  })

  it('attachments: list, upload as form data, delete', async () => {
    const fetchMock = mockFetch()
    await portal.getTicketAttachments('TKT-1')
    expect(lastCall(fetchMock).url).toBe('/api/admin/tickets/TKT-1/attachments')

    await portal.uploadTicketAttachment('TKT-1', new File(['x'], 'a.txt'))
    const upload = lastCall(fetchMock)
    expect([upload.method, upload.url]).toEqual(['POST', '/api/admin/tickets/TKT-1/attachments'])
    expect((upload.body as FormData).get('file')).toBeInstanceOf(File)
    expect(upload.headers['X-Requested-With']).toBe('ServiceDesk')
    expect(upload.headers).not.toHaveProperty('Content-Type')

    await portal.deleteTicketAttachment('TKT-1', 9)
    const del = lastCall(fetchMock)
    expect([del.method, del.url]).toEqual(['DELETE', '/api/admin/tickets/TKT-1/attachments/9'])
  })
})

describe('administrator downloads', () => {
  it('attachment download saves under the original file name', async () => {
    const page = fakeDownloadPage()
    const fetchMock = mockFetch(new Response('bytes'))
    await portal.downloadTicketAttachment('TKT-1', attachment)
    const call = lastCall(fetchMock)
    expect(call.url).toBe('/api/admin/tickets/TKT-1/attachments/9/download')
    expect(call.init.credentials).toBe('include')
    expect(page.link.download).toBe('log.txt')
    expect(page.link.click).toHaveBeenCalledOnce()
    expect(page.revoke).toHaveBeenCalledWith('blob:fake-url')
  })

  it('attachment download shows the server message on failure', async () => {
    const page = fakeDownloadPage()
    mockFetch(jsonResponse({ detail: 'The attachment file is missing on the server' }, 404))
    await expect(portal.downloadTicketAttachment('TKT-1', attachment)).rejects.toMatchObject({
      status: 404,
      message: 'The attachment file is missing on the server',
    })
    expect(page.link.click).not.toHaveBeenCalled()
  })

  it('attachment download uses a plain message when the error has no JSON', async () => {
    fakeDownloadPage()
    mockFetch(textResponse('Bad gateway', 502))
    await expect(portal.downloadTicketAttachment('TKT-1', attachment)).rejects.toMatchObject({
      status: 502,
      message: 'Unable to download this file.',
    })
  })

  it('report download takes the file name from the server', async () => {
    const page = fakeDownloadPage()
    const fetchMock = mockFetch(
      new Response('a,b', {
        headers: { 'Content-Disposition': 'attachment; filename="summary_2026-12-01_to_2026-12-10.csv"' },
      }),
    )
    await portal.downloadReport('summary.csv', 'date_from=2026-12-01&date_to=2026-12-10')
    expect(lastCall(fetchMock).url).toBe(
      '/api/admin/reports/summary.csv?date_from=2026-12-01&date_to=2026-12-10',
    )
    expect(page.link.download).toBe('summary_2026-12-01_to_2026-12-10.csv')
    expect(page.link.click).toHaveBeenCalledOnce()
  })

  it('report download falls back to the endpoint name and works without a query', async () => {
    const page = fakeDownloadPage()
    const fetchMock = mockFetch(new Response('a,b'))
    await portal.downloadReport('workload.csv', '')
    expect(lastCall(fetchMock).url).toBe('/api/admin/reports/workload.csv')
    expect(page.link.download).toBe('workload.csv')
  })

  it('report download shows "too many tickets" in the page instead of saving', async () => {
    const page = fakeDownloadPage()
    mockFetch(jsonResponse({ detail: 'More than 10,000 tickets match. Narrow the date range or the filters.' }, 422))
    await expect(portal.downloadReport('tickets.csv', '')).rejects.toMatchObject({
      status: 422,
      message: 'More than 10,000 tickets match. Narrow the date range or the filters.',
    })
    expect(page.create).not.toHaveBeenCalled()
  })

  it('report download reports an expired session as 401', async () => {
    fakeDownloadPage()
    mockFetch(jsonResponse({ detail: 'Not authenticated' }, 401))
    await expect(portal.downloadReport('summary.csv', '')).rejects.toMatchObject({ status: 401 })
  })

  it('report download has a plain message when there is no JSON', async () => {
    fakeDownloadPage()
    mockFetch(textResponse('oops', 500))
    await expect(portal.downloadReport('summary.csv', '')).rejects.toMatchObject({
      message: 'Unable to download the report.',
    })
  })
})

describe('administrator audit, category and account calls', () => {
  it('audit', async () => {
    const fetchMock = mockFetch()
    await portal.getAuditLogs('')
    expect(lastCall(fetchMock).url).toBe('/api/admin/audit')
    await portal.getAuditLogs('action=login_failed&page=2')
    expect(lastCall(fetchMock).url).toBe('/api/admin/audit?action=login_failed&page=2')
    await portal.getAuditFilters()
    expect(lastCall(fetchMock).url).toBe('/api/admin/audit/filters')
  })

  it('categories', async () => {
    const fetchMock = mockFetch()
    await portal.getCategories()
    expect(lastCall(fetchMock).url).toBe('/api/admin/categories')

    await portal.createCategory('Network', 'Wi-Fi and VPN')
    let call = lastCall(fetchMock)
    expect([call.method, call.json]).toEqual(['POST', { name: 'Network', description: 'Wi-Fi and VPN' }])

    await portal.createCategory('Network', '')
    expect(lastCall(fetchMock).json).toEqual({ name: 'Network', description: null })

    await portal.updateCategory(4, { description: null })
    call = lastCall(fetchMock)
    expect([call.method, call.url, call.json]).toEqual(['PATCH', '/api/admin/categories/4', { description: null }])

    await portal.updateCategory(4, { name: 'New' })
    expect(lastCall(fetchMock).json).toEqual({ name: 'New' }) // unchanged fields are not sent

    await portal.deactivateCategory(4)
    expect(lastCall(fetchMock)).toMatchObject({ method: 'POST', url: '/api/admin/categories/4/deactivate' })
    await portal.reactivateCategory(4)
    expect(lastCall(fetchMock)).toMatchObject({ method: 'POST', url: '/api/admin/categories/4/reactivate' })
  })

  it('administrator accounts', async () => {
    const fetchMock = mockFetch()
    await portal.getAdmins()
    expect(lastCall(fetchMock).url).toBe('/api/admin/admins')

    await portal.createAdminAccount('NEWADM', 'New Admin', 'long-password-1')
    expect(lastCall(fetchMock).json).toEqual({
      admin_id: 'NEWADM',
      full_name: 'New Admin',
      password: 'long-password-1',
    })

    await portal.renameAdmin(3, 'Renamed')
    let call = lastCall(fetchMock)
    expect([call.method, call.url, call.json]).toEqual(['PATCH', '/api/admin/admins/3', { full_name: 'Renamed' }])

    await portal.deactivateAdmin(3)
    expect(lastCall(fetchMock).url).toBe('/api/admin/admins/3/deactivate')
    await portal.reactivateAdmin(3)
    expect(lastCall(fetchMock).url).toBe('/api/admin/admins/3/reactivate')

    await portal.resetAdminPassword(3, 'reset-pass-77')
    call = lastCall(fetchMock)
    expect([call.method, call.url, call.json]).toEqual([
      'POST', '/api/admin/admins/3/reset-password', { new_password: 'reset-pass-77' },
    ])
  })

  it('change own password', async () => {
    const fetchMock = mockFetch(emptyResponse())
    await portal.changeOwnPassword('old-pass-1', 'new-pass-22')
    const call = lastCall(fetchMock)
    expect([call.method, call.url]).toEqual(['POST', '/api/admin/admins/me/password'])
    expect(call.json).toEqual({ current_password: 'old-pass-1', new_password: 'new-pass-22' })
  })
})

describe('administrator statistics and reports', () => {
  it('statistics', async () => {
    const fetchMock = mockFetch()
    await portal.getStatistics(30)
    expect(lastCall(fetchMock).url).toBe('/api/admin/dashboard/statistics?days=30')
  })

  it('report queries are added only when there is one', async () => {
    const fetchMock = mockFetch()
    await portal.getSummaryReport('')
    expect(lastCall(fetchMock).url).toBe('/api/admin/reports/summary')
    await portal.getSummaryReport('date_from=2026-12-01&date_to=2026-12-05')
    expect(lastCall(fetchMock).url).toBe(
      '/api/admin/reports/summary?date_from=2026-12-01&date_to=2026-12-05',
    )
    await portal.getWorkloadReport('date_from=2026-12-01')
    expect(lastCall(fetchMock).url).toBe('/api/admin/reports/workload?date_from=2026-12-01')
    await portal.getTicketExportCount('status=Open')
    expect(lastCall(fetchMock).url).toBe('/api/admin/reports/tickets/count?status=Open')
  })
})

describe('employee management calls', () => {
  it('list and create', async () => {
    const fetchMock = mockFetch()
    await employees.getEmployees('')
    expect(lastCall(fetchMock).url).toBe('/api/admin/employees')
    await employees.getEmployees('q=asha')
    expect(lastCall(fetchMock).url).toBe('/api/admin/employees?q=asha')

    await employees.createEmployee('EMP9', 'New Person', 'long-password-1')
    const call = lastCall(fetchMock)
    expect([call.method, call.url]).toEqual(['POST', '/api/admin/employees'])
    expect(call.json).toEqual({ employee_id: 'EMP9', full_name: 'New Person', password: 'long-password-1' })
  })

  it('import: file as form data, dry run only when asked', async () => {
    const fetchMock = mockFetch()
    const file = new File(['employee_id,full_name,password\n'], 'e.csv', { type: 'text/csv' })

    await employees.importEmployees(file, true)
    let call = lastCall(fetchMock)
    expect([call.method, call.url]).toEqual(['POST', '/api/admin/employees/import?dry_run=true'])
    expect(call.body).toBeInstanceOf(FormData)
    expect(call.headers).not.toHaveProperty('Content-Type')
    expect(call.headers['X-Requested-With']).toBe('ServiceDesk')

    await employees.importEmployees(file, false)
    call = lastCall(fetchMock)
    expect(call.url).toBe('/api/admin/employees/import')
    expect((call.body as FormData).get('file')).toBeInstanceOf(File)
  })

  it('rename, reset password, deactivate, activate', async () => {
    const fetchMock = mockFetch()
    await employees.renameEmployee(8, 'New Name')
    let call = lastCall(fetchMock)
    expect([call.method, call.url, call.json]).toEqual(['PATCH', '/api/admin/employees/8', { full_name: 'New Name' }])

    await employees.resetEmployeePassword(8, 'reset-pass-77')
    call = lastCall(fetchMock)
    expect([call.method, call.url, call.json]).toEqual([
      'POST', '/api/admin/employees/8/reset-password', { new_password: 'reset-pass-77' },
    ])

    await employees.deactivateEmployee(8)
    expect(lastCall(fetchMock)).toMatchObject({ method: 'POST', url: '/api/admin/employees/8/deactivate' })
    await employees.activateEmployee(8)
    expect(lastCall(fetchMock)).toMatchObject({ method: 'POST', url: '/api/admin/employees/8/activate' })
  })
})

describe('every write call carries the CSRF header', () => {
  it('POST, PATCH and DELETE calls all send X-Requested-With', async () => {
    const fetchMock = mockFetch()
    await portal.changePriority('T', 'Low')
    await portal.deleteTicketAttachment('T', 1)
    await portal.deactivateAdmin(1)
    await employees.deactivateEmployee(1)
    await auth.logout()
    expect(fetchMock.mock.calls).toHaveLength(5)
    for (let i = 0; i < 5; i++) {
      expect(lastCall(fetchMock, i).headers['X-Requested-With']).toBe('ServiceDesk')
    }
  })
})
