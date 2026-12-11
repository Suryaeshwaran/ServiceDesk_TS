import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyResponse, fakeDownloadPage, jsonResponse, lastCall, mockFetch } from '../test/http'
import { ApiError as ClientApiError } from './client'
import * as auth from './employeeAuth'
import * as portal from './employeePortal'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('employee sign-in calls', () => {
  it('login sends employee_id and password', async () => {
    const fetchMock = mockFetch(jsonResponse({ employee_id: 'E1', full_name: 'A', last_login_at: null }))
    const me = await auth.loginEmployee('E1', 'secret-pass')
    const call = lastCall(fetchMock)
    expect([call.method, call.url]).toEqual(['POST', '/api/employee/auth/login'])
    expect(call.json).toEqual({ employee_id: 'E1', password: 'secret-pass' })
    expect(me.employee_id).toBe('E1')
  })

  it('me and logout use the right paths', async () => {
    const fetchMock = mockFetch(jsonResponse({}), emptyResponse())
    await auth.getCurrentEmployee()
    expect(lastCall(fetchMock)).toMatchObject({ method: 'GET', url: '/api/employee/auth/me' })
    expect(await auth.logoutEmployee()).toBeUndefined()
    expect(lastCall(fetchMock)).toMatchObject({ method: 'POST', url: '/api/employee/auth/logout' })
  })

  it('change password sends both passwords', async () => {
    const fetchMock = mockFetch(emptyResponse())
    await auth.changeEmployeePassword('old-pass-1', 'new-pass-22')
    const call = lastCall(fetchMock)
    expect([call.method, call.url]).toEqual(['POST', '/api/employee/auth/change-password'])
    expect(call.json).toEqual({ current_password: 'old-pass-1', new_password: 'new-pass-22' })
  })

  it('a wrong password surfaces as ApiError 401 with the server message', async () => {
    mockFetch(jsonResponse({ detail: 'Invalid Employee ID or password' }, 401))
    const error = await auth.loginEmployee('E1', 'bad').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(auth.ApiError)
    expect(auth.ApiError).toBe(ClientApiError)
    expect(error).toMatchObject({ status: 401, message: 'Invalid Employee ID or password' })
  })
})

describe('employee ticket calls', () => {
  it('lists categories and own tickets', async () => {
    const fetchMock = mockFetch(jsonResponse([]), jsonResponse([]))
    await portal.getCategories()
    expect(lastCall(fetchMock).url).toBe('/api/employee/categories')
    await portal.getMyTickets()
    expect(lastCall(fetchMock)).toMatchObject({ method: 'GET', url: '/api/employee/tickets' })
  })

  it('submitTicket sends only the ticket fields, never an employee id', async () => {
    const fetchMock = mockFetch(jsonResponse({}))
    const input = {
      category_id: 3,
      subject: 'Printer',
      description: 'Broken',
      requested_priority: 'High' as const,
    }
    await portal.submitTicket(input)
    const call = lastCall(fetchMock)
    expect([call.method, call.url]).toEqual(['POST', '/api/employee/tickets'])
    expect(call.json).toEqual(input)
    expect(Object.keys(call.json)).not.toContain('employee_id')
  })

  it('ticket numbers are escaped in the URL', async () => {
    const fetchMock = mockFetch(jsonResponse({}))
    await portal.getMyTicket('TKT-2026-000001')
    expect(lastCall(fetchMock).url).toBe('/api/employee/tickets/TKT-2026-000001')
    await portal.getMyTicket('../admin/x?y=1#z')
    expect(lastCall(fetchMock).url).toBe(
      '/api/employee/tickets/..%2Fadmin%2Fx%3Fy%3D1%23z',
    )
  })

  it('comments: list and add', async () => {
    const fetchMock = mockFetch(jsonResponse([]), jsonResponse({}))
    await portal.getTicketComments('TKT-1')
    expect(lastCall(fetchMock)).toMatchObject({ method: 'GET', url: '/api/employee/tickets/TKT-1/comments' })
    await portal.addTicketComment('TKT-1', 'Hello')
    const call = lastCall(fetchMock)
    expect([call.method, call.url]).toEqual(['POST', '/api/employee/tickets/TKT-1/comments'])
    expect(call.json).toEqual({ comment: 'Hello' })
  })
})

describe('employee attachment calls', () => {
  it('list, upload and delete', async () => {
    const fetchMock = mockFetch(jsonResponse([]), jsonResponse({}), emptyResponse())
    await portal.getTicketAttachments('TKT-1')
    expect(lastCall(fetchMock).url).toBe('/api/employee/tickets/TKT-1/attachments')

    const file = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    await portal.uploadTicketAttachment('TKT-1', file)
    const upload = lastCall(fetchMock)
    expect([upload.method, upload.url]).toEqual(['POST', '/api/employee/tickets/TKT-1/attachments'])
    expect(upload.body).toBeInstanceOf(FormData)
    expect((upload.body as FormData).get('file')).toBeInstanceOf(File)
    expect(upload.headers).not.toHaveProperty('Content-Type')
    expect(upload.headers['X-Requested-With']).toBe('ServiceDesk')

    await portal.deleteTicketAttachment('TKT-1', 7)
    const del = lastCall(fetchMock)
    expect([del.method, del.url]).toEqual(['DELETE', '/api/employee/tickets/TKT-1/attachments/7'])
  })

  it('download fetches the file with the cookie and saves it under its own name', async () => {
    const page = fakeDownloadPage()
    const fetchMock = mockFetch(new Response('file-bytes'))
    await portal.downloadTicketAttachment('TKT-1', {
      id: 7,
      original_filename: 'report.pdf',
      content_type: 'application/pdf',
      file_size_bytes: 10,
      uploader_type: 'Employee',
      uploaded_at: '2026-12-01T00:00:00Z',
    })
    const call = lastCall(fetchMock)
    expect(call.url).toBe('/api/employee/tickets/TKT-1/attachments/7/download')
    expect(call.init.credentials).toBe('include')
    expect(page.link.download).toBe('report.pdf')
    expect(page.link.href).toBe('blob:fake-url')
    expect(page.link.click).toHaveBeenCalledOnce()
    expect(page.link.remove).toHaveBeenCalledOnce()
    expect(page.revoke).toHaveBeenCalledWith('blob:fake-url')
  })

  it('download failure gives ApiError with a plain message and saves nothing', async () => {
    const page = fakeDownloadPage()
    mockFetch(jsonResponse({ detail: 'The attachment file is missing on the server' }, 404))
    const error = await portal
      .downloadTicketAttachment('TKT-1', {
        id: 7, original_filename: 'x.txt', content_type: null,
        file_size_bytes: 1, uploader_type: 'Employee', uploaded_at: '',
      })
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ClientApiError)
    expect(error).toMatchObject({ status: 404, message: 'Unable to download this file.' })
    expect(page.link.click).not.toHaveBeenCalled()
    expect(page.create).not.toHaveBeenCalled()
  })
})
