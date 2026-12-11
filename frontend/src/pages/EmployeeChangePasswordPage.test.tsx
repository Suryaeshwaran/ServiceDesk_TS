import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EmployeeContext } from '../employeeContext'
import { jsonResponse, lastCall, mockFetch, emptyResponse } from '../test/http'
import { renderWithRouter } from '../test/render'
import EmployeeChangePasswordPage from './EmployeeChangePasswordPage'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const EMPLOYEE = { employee_id: 'WTL-999', full_name: 'Asha Rao', last_login_at: null }

function renderPage(sessionExpired = vi.fn()) {
  renderWithRouter(
    <EmployeeContext.Provider value={{ employee: EMPLOYEE, sessionExpired }}>
      <EmployeeChangePasswordPage />
    </EmployeeContext.Provider>,
    { route: '/portal/account/password' },
  )
  return { sessionExpired }
}

async function fill(current: string, next: string, confirm: string) {
  await userEvent.type(screen.getByLabelText('Current password'), current)
  await userEvent.type(screen.getByLabelText('New password (8 to 128 characters)'), next)
  await userEvent.type(screen.getByLabelText('Confirm new password'), confirm)
}

function submit() {
  return userEvent.click(screen.getByRole('button', { name: 'Change password' }))
}

describe('EmployeeChangePasswordPage: the form', () => {
  it('keeps the button disabled until all three fields are filled', async () => {
    renderPage()
    const button = screen.getByRole('button', { name: 'Change password' })
    expect(button).toBeDisabled()
    await fill('old-pass-1', 'new-pass-22', 'new-pass-22')
    expect(button).toBeEnabled()
  })

  it('uses password inputs with the right autocomplete hints', () => {
    renderPage()
    expect(screen.getByLabelText('Current password')).toHaveAttribute('type', 'password')
    expect(screen.getByLabelText('Current password')).toHaveAttribute('autocomplete', 'current-password')
    expect(screen.getByLabelText('New password (8 to 128 characters)')).toHaveAttribute('autocomplete', 'new-password')
    expect(screen.getByLabelText('Confirm new password')).toHaveAttribute('autocomplete', 'new-password')
  })
})

describe('EmployeeChangePasswordPage: checks before sending', () => {
  it('refuses when the new passwords do not match, and sends nothing', async () => {
    const fetchMock = mockFetch()
    renderPage()
    await fill('old-pass-1', 'new-pass-22', 'new-pass-23')
    await submit()
    expect(screen.getByText('The new passwords do not match.')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses a new password shorter than 8 characters', async () => {
    const fetchMock = mockFetch()
    renderPage()
    await fill('old-pass-1', 'short7!', 'short7!')
    await submit()
    expect(
      screen.getByText('The new password must be 8 to 128 characters.'),
    ).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('accepts exactly 8 characters (the lower limit)', async () => {
    const fetchMock = mockFetch(emptyResponse(204))
    renderPage()
    await fill('old-pass-1', 'eight-88', 'eight-88')
    await submit()
    await screen.findByRole('status')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('EmployeeChangePasswordPage: submitting', () => {
  it('sends the current and new password to the change-password endpoint', async () => {
    const fetchMock = mockFetch(emptyResponse(204))
    renderPage()
    await fill('old-pass-1', 'new-pass-22', 'new-pass-22')
    await submit()

    await screen.findByRole('status')
    const call = lastCall(fetchMock)
    expect(call.method).toBe('POST')
    expect(call.url).toBe('/api/employee/auth/change-password')
    expect(call.json).toEqual({
      current_password: 'old-pass-1',
      new_password: 'new-pass-22',
    })
  })

  it('confirms success, clears the fields, and says other sessions were signed out', async () => {
    mockFetch(emptyResponse(204))
    renderPage()
    await fill('old-pass-1', 'new-pass-22', 'new-pass-22')
    await submit()

    expect(
      await screen.findByText('Your password was changed. Your other sessions were signed out.'),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Current password')).toHaveValue('')
    expect(screen.getByLabelText('New password (8 to 128 characters)')).toHaveValue('')
    expect(screen.getByLabelText('Confirm new password')).toHaveValue('')
  })

  it('shows the server message when the current password is wrong', async () => {
    mockFetch(jsonResponse({ detail: 'Current password is incorrect' }, 400))
    renderPage()
    await fill('wrong-pass', 'new-pass-22', 'new-pass-22')
    await submit()

    expect(await screen.findByText('Current password is incorrect')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    // Fields are kept so the employee can correct the mistake
    expect(screen.getByLabelText('New password (8 to 128 characters)')).toHaveValue('new-pass-22')
  })

  it('shows a generic message when the failure has no server text', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    renderPage()
    await fill('old-pass-1', 'new-pass-22', 'new-pass-22')
    await submit()

    expect(
      await screen.findByText('Unable to change the password. Please try again.'),
    ).toBeInTheDocument()
  })

  it('ends the session when the server says 401', async () => {
    mockFetch(jsonResponse({ detail: 'Not authenticated' }, 401))
    const { sessionExpired } = renderPage()
    await fill('old-pass-1', 'new-pass-22', 'new-pass-22')
    await submit()

    await waitFor(() => expect(sessionExpired).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('Unable to change the password. Please try again.')).not.toBeInTheDocument()
  })

  it('clears the previous success message when a new submit starts', async () => {
    mockFetch(emptyResponse(204), jsonResponse({ detail: 'Current password is incorrect' }, 400))
    renderPage()
    await fill('old-pass-1', 'new-pass-22', 'new-pass-22')
    await submit()
    await screen.findByRole('status')

    await fill('wrong-pass', 'new-pass-33', 'new-pass-33')
    await submit()
    expect(await screen.findByText('Current password is incorrect')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('has a link back to the portal', () => {
    renderPage()
    expect(screen.getByRole('link', { name: 'Back to portal' })).toHaveAttribute('href', '/portal')
  })
})
