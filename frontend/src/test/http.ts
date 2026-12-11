import { vi } from 'vitest'

// Replaces fetch for one test. Each call gets the next queued response; when the
// queue is empty it answers 200 with an empty JSON object.
export function mockFetch(...responses: Response[]) {
  const queue = [...responses]
  const fn = vi.fn(async (..._args: Parameters<typeof fetch>) => {
    return queue.shift() ?? jsonResponse({})
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

export function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

export function emptyResponse(status = 204): Response {
  return new Response(null, { status })
}

export function textResponse(text: string, status = 500): Response {
  return new Response(text, { status, headers: { 'Content-Type': 'text/html' } })
}

// What the last fetch call received, in a form that is easy to check
export function lastCall(fn: ReturnType<typeof mockFetch>, index = -1) {
  const calls = fn.mock.calls
  const [url, init] = calls.at(index) as [string, RequestInit | undefined]
  const headers = (init?.headers ?? {}) as Record<string, string>
  return {
    url,
    init: init ?? {},
    method: init?.method ?? 'GET',
    headers,
    body: init?.body,
    json: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
  }
}

// A stand-in for the page, so downloads can be tested without a browser
export function fakeDownloadPage() {
  const link = { href: '', download: '', click: vi.fn(), remove: vi.fn() }
  vi.stubGlobal('document', {
    createElement: vi.fn(() => link),
    body: { appendChild: vi.fn() },
  })
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fake-url')
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  return { link, create, revoke }
}
