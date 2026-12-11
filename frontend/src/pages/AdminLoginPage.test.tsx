import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Route } from 'react-router-dom'
import { jsonResponse, lastCall, mockFetch } from '../test/http'
import { Page, renderRoutes } from '../test/render'
import AdminLoginPage from './AdminLoginPage'

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderPage() {
  return renderRoutes(
    <>
      <Route path="/admin" element={<AdminLoginPage />} />
      <Route path="/admin/dashboard" element={<Page name="Dashboard page" />} />
    </>,
    { route: '/admin' },
  )
}

async function fill(adminId: string, password: string) {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Administrator ID'), adminId)
  await user.type(screen.getByLabelText('Password'), password)
  return user
}

describe('AdminLoginPage', () => {
  it('shows the form', () => {
    renderPage()
    expect(screen.getByRole('heading', { name: 'Administrator Login' })).toBeInTheDocument()
    expect(screen.getByLabelText('Administrator ID')).toBeInTheDocument()
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password')
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('signs in with the trimmed ID and goes to the dashboard', async () => {
    const fetchMock = mockFetch(jsonResponse({ id: 1, admin_id: 'ADMIN1' }))
    renderPage()
    const user = await fill('  ADMIN1 ', 'Secret-Pass-1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByText('Dashboard page')).toBeInTheDocument()
    const call = lastCall(fetchMock)
    expect([call.method, call.url]).toEqual(['POST', '/api/admin/auth/login'])
    expect(call.json).toEqual({ admin_id: 'ADMIN1', password: 'Secret-Pass-1' })
    expect(call.headers['X-Requested-With']).toBe('ServiceDesk')
  })

  it('does not trim or change the password', async () => {
    const fetchMock = mockFetch(jsonResponse({}))
    renderPage()
    const user = await fill('ADMIN1', ' pass with spaces ')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await screen.findByText('Dashboard page')
    expect(lastCall(fetchMock).json.password).toBe(' pass with spaces ')
  })

  it('shows the server message and stays on the page when the sign-in fails', async () => {
    mockFetch(jsonResponse({ detail: 'Invalid administrator ID or password' }, 401))
    renderPage()
    const user = await fill('ADMIN1', 'wrong-pass')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid administrator ID or password')
    expect(screen.queryByText('Dashboard page')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
    expect(screen.getByLabelText('Administrator ID')).toBeEnabled()
  })

  it('shows the rate-limit message', async () => {
    mockFetch(jsonResponse({ detail: 'Too many failed login attempts. Please try again later.' }, 429))
    renderPage()
    const user = await fill('ADMIN1', 'wrong-pass')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many failed login attempts')
  })

  it('shows a friendly message when the server cannot be reached', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    renderPage()
    const user = await fill('ADMIN1', 'Secret-Pass-1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to reach the server. Please try again.',
    )
  })

  it('locks the form and shows progress while signing in', async () => {
    let finish: (r: Response) => void = () => {}
    const fetchMock = mockFetch()
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (finish = resolve)))
    renderPage()
    const user = await fill('ADMIN1', 'Secret-Pass-1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    const busy = await screen.findByRole('button', { name: 'Signing in...' })
    expect(busy).toBeDisabled()
    expect(screen.getByLabelText('Administrator ID')).toBeDisabled()
    expect(screen.getByLabelText('Password')).toBeDisabled()

    finish(jsonResponse({}))
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument()
  })

  it('removes the old error when trying again', async () => {
    mockFetch(jsonResponse({ detail: 'Invalid administrator ID or password' }, 401), jsonResponse({}))
    renderPage()
    const user = await fill('ADMIN1', 'wrong-pass')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await screen.findByRole('alert')

    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument()
  })

  it('does not send anything when a field is empty', async () => {
    const fetchMock = mockFetch()
    renderPage()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Administrator ID'), 'ADMIN1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
