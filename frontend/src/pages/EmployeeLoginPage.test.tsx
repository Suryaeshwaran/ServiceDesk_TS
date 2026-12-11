import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Route } from 'react-router-dom'
import { jsonResponse, lastCall, mockFetch } from '../test/http'
import { Page, renderRoutes } from '../test/render'
import EmployeeLoginPage from './EmployeeLoginPage'

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderPage() {
  return renderRoutes(
    <>
      <Route path="/" element={<EmployeeLoginPage />} />
      <Route path="/portal" element={<Page name="Portal home" />} />
    </>,
    { route: '/' },
  )
}

async function fill(employeeId: string, password: string) {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Employee ID'), employeeId)
  await user.type(screen.getByLabelText('Password'), password)
  return user
}

describe('EmployeeLoginPage', () => {
  it('shows the form with its limits', () => {
    renderPage()
    expect(screen.getByRole('heading', { name: 'IT Support' })).toBeInTheDocument()
    expect(screen.getByText('Sign in to raise or view IT support tickets.')).toBeInTheDocument()
    const id = screen.getByLabelText('Employee ID')
    expect(id).toHaveAttribute('placeholder', 'e.g. WTL-999')
    expect(id).toHaveAttribute('maxlength', '50')
    expect(screen.getByLabelText('Password')).toHaveAttribute('maxlength', '128')
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password')
  })

  it('trims and upper-cases the Employee ID, then opens the portal', async () => {
    const fetchMock = mockFetch(jsonResponse({ employee_id: 'WTL-999' }))
    renderPage()
    const user = await fill('  wtl-999 ', 'Secret-Pass-1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByText('Portal home')).toBeInTheDocument()
    const call = lastCall(fetchMock)
    expect([call.method, call.url]).toEqual(['POST', '/api/employee/auth/login'])
    expect(call.json).toEqual({ employee_id: 'WTL-999', password: 'Secret-Pass-1' })
    expect(call.headers['X-Requested-With']).toBe('ServiceDesk')
  })

  it('shows the server message, stays on the page and clears the password', async () => {
    mockFetch(jsonResponse({ detail: 'Invalid Employee ID or password' }, 401))
    renderPage()
    const user = await fill('WTL-999', 'wrong-pass')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid Employee ID or password')
    expect(screen.queryByText('Portal home')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Password')).toHaveValue('')
    expect(screen.getByLabelText('Employee ID')).toHaveValue('WTL-999') // ID is kept
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  })

  it('shows the rate-limit message', async () => {
    mockFetch(jsonResponse({ detail: 'Too many failed login attempts. Please try again later.' }, 429))
    renderPage()
    const user = await fill('WTL-999', 'wrong-pass')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many failed login attempts')
  })

  it('shows a friendly message when the server cannot be reached', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    renderPage()
    const user = await fill('WTL-999', 'Secret-Pass-1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to reach the server. Please try again.',
    )
    expect(screen.getByLabelText('Password')).toHaveValue('')
  })

  it('locks the form while signing in', async () => {
    let finish: (r: Response) => void = () => {}
    const fetchMock = mockFetch()
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (finish = resolve)))
    renderPage()
    const user = await fill('WTL-999', 'Secret-Pass-1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('button', { name: 'Signing in...' })).toBeDisabled()
    expect(screen.getByLabelText('Employee ID')).toBeDisabled()
    expect(screen.getByLabelText('Password')).toBeDisabled()

    finish(jsonResponse({}))
    expect(await screen.findByText('Portal home')).toBeInTheDocument()
  })

  it('does not send anything when a field is empty', async () => {
    const fetchMock = mockFetch()
    renderPage()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Password'), 'Secret-Pass-1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
