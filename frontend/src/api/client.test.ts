import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyResponse, jsonResponse, lastCall, mockFetch, textResponse } from '../test/http'
import { ApiError, request } from './client'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('request: what is sent', () => {
  it('sends the cookie, the CSRF header and JSON content type', async () => {
    const fetchMock = mockFetch(jsonResponse({ ok: true }))
    await request('/api/thing')
    const call = lastCall(fetchMock)
    expect(call.url).toBe('/api/thing')
    expect(call.method).toBe('GET')
    expect(call.init.credentials).toBe('include')
    expect(call.headers['X-Requested-With']).toBe('ServiceDesk')
    expect(call.headers['Content-Type']).toBe('application/json')
  })

  it('passes the method and body through', async () => {
    const fetchMock = mockFetch(jsonResponse({}))
    await request('/api/thing', { method: 'POST', body: JSON.stringify({ a: 1 }) })
    const call = lastCall(fetchMock)
    expect(call.method).toBe('POST')
    expect(call.json).toEqual({ a: 1 })
  })

  it('does not set a content type for uploads, so the browser adds the boundary', async () => {
    const fetchMock = mockFetch(jsonResponse({}))
    const form = new FormData()
    form.append('file', new File(['x'], 'a.txt'))
    await request('/api/upload', { method: 'POST', body: form })
    const call = lastCall(fetchMock)
    expect(call.body).toBe(form)
    expect(call.headers).not.toHaveProperty('Content-Type')
    expect(call.headers['X-Requested-With']).toBe('ServiceDesk')
  })

  it('keeps the CSRF header even when the caller adds other headers', async () => {
    const fetchMock = mockFetch(jsonResponse({}))
    await request('/api/thing', { headers: { 'X-Extra': '1' } })
    const call = lastCall(fetchMock)
    expect(call.headers['X-Extra']).toBe('1')
    expect(call.headers['X-Requested-With']).toBe('ServiceDesk')
    expect(call.init.credentials).toBe('include')
  })
})

describe('request: what comes back', () => {
  it('returns the JSON body', async () => {
    mockFetch(jsonResponse({ name: 'Asha' }))
    expect(await request('/api/thing')).toEqual({ name: 'Asha' })
  })

  it('returns undefined for 204 without reading a body', async () => {
    mockFetch(emptyResponse(204))
    expect(await request('/api/thing', { method: 'POST' })).toBeUndefined()
  })
})

describe('request: errors', () => {
  it('throws ApiError with the status and the message from the server', async () => {
    mockFetch(jsonResponse({ detail: 'Invalid Employee ID or password' }, 401))
    const error = await request('/api/x').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toBeInstanceOf(Error)
    expect((error as ApiError).status).toBe(401)
    expect((error as ApiError).message).toBe('Invalid Employee ID or password')
  })

  it.each([400, 403, 404, 409, 413, 429, 500])('keeps status %d', async (status) => {
    mockFetch(jsonResponse({ detail: 'nope' }, status))
    await expect(request('/api/x')).rejects.toMatchObject({ status, message: 'nope' })
  })

  it('uses a generic message when the detail is a list (validation errors)', async () => {
    mockFetch(jsonResponse({ detail: [{ loc: ['body', 'x'], msg: 'bad' }] }, 422))
    await expect(request('/api/x')).rejects.toMatchObject({
      status: 422,
      message: 'Request failed',
    })
  })

  it('uses a generic message when the body is not JSON', async () => {
    mockFetch(textResponse('<html>Bad gateway</html>', 502))
    await expect(request('/api/x')).rejects.toMatchObject({
      status: 502,
      message: 'Request failed',
    })
  })

  it('uses a generic message when the JSON has no detail', async () => {
    mockFetch(jsonResponse({ error: 'x' }, 500))
    await expect(request('/api/x')).rejects.toMatchObject({ message: 'Request failed' })
  })

  it('lets a network failure through unchanged', async () => {
    const fn = mockFetch()
    fn.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(request('/api/x')).rejects.toThrow('Failed to fetch')
  })
})
