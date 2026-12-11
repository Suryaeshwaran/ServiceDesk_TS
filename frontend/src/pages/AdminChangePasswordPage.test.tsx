import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Outlet, Route } from 'react-router-dom'
import type { AdminOutletContext } from '../adminContext'
import { emptyResponse, jsonResponse, lastCall, mockFetch } from '../test/http'
import { renderRoutes } from '../test/render'
import AdminChangePasswordPage from './AdminChangePasswordPage'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// The page reads its context from the router outlet, as AdminLayout provides it
function renderPage(sessionExpired = vi.fn()) {
  const context: AdminOutletContext = {
    admin: { id: 1, admin_id: 'ADMIN1', full_name: 'Test Admin', role_name: 'Administrator', last_login_at: null },
    sessionExpired,
  }
  renderRoutes(
    <Route element={<Outlet context={context} />}>
      <Route path="/admin/account/password" element={<AdminChangePasswordPage />} />
    </Route>,
    { route: '/admin/account/password' },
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

describe('AdminChangePasswordPage: the form', () => {
  it('keeps the button disabled until all three fields are filled', async () => {
    renderPage()
    const button = screen.getByRole('button', { name: 'Change password' })
    expect(button).toBeDisabled()
    await fill('old-pass-1', 'new-pass-22', 'new-pass-22')
    expect(button).toBeEnabled()
  })

  it('uses password inputs with autocomplete hints', () => {
    renderPage()
    expect(screen.getByLabelText('Current password')).toHaveAttribute('type', 'password')
    expect(screen.getByLabelText('Current password')).toHaveAttribute('autocomplete', 'current-password')
    expect(screen.getByLabelText('New password (8 to 128 characters)')).toHaveAttribute('autocomplete', 'new-password')
    expect(screen.getByLabelText('Confirm new password')).toHaveAttribute('autocomplete', 'new-password')
  })

  it('links back to the administrators page', () => {
    renderPage()
    expect(screen.getByRole('link', { name: 'Back to administrators' })).toHaveAttribute(
      'href',
      '/admin/admins',
    )
  })
})

describe('AdminChangePasswordPage: checks before sending', () => {
  it('refuses when the new passwords do not match, and sends nothing', async () => {
    const fetchMock = mockFetch()
    renderPage()
    await fill('old-pass-1', 'new-pass-22', 'new-pass-23')
    await submit()
    expect(screen.getByText('The new passwords do not match.')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses a new password shorter than 8 characters, and sends nothing', async () => {
    const fetchMock = mockFetch()
    renderPage()
    await fill('old-pass-1', 'short7!', 'short7!')
    await submit()
    expect(screen.getByText('The new password must be 8 to 128 characters.')).toBeInTheDocument()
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

describe('AdminChangePasswordPage: submitting', () => {
  it('sends the current and new password to the admin endpoint', async () => {
    const fetchMock = mockFetch(emptyResponse(204))
    renderPage()
    await fill('old-pass-1', 'new-pass-22', 'new-pass-22')
    await submit()

    await screen.findByRole('status')
    const call = lastCall(fetchMock)
    expect(call.method).toBe('POST')
    expect(call.url).toBe('/api/admin/admins/me/password')
    expect(call.json).toEqual({ current_password: 'old-pass-1', new_password: 'new-pass-22' })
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

  it('shows the server message when the current password is wrong, and keeps the new one', async () => {
    mockFetch(jsonResponse({ detail: 'Current password is incorrect' }, 400))
    renderPage()
    await fill('wrong-pass', 'new-pass-22', 'new-pass-22')
    await submit()

    expect(await screen.findByText('Current password is incorrect')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByLabelText('New password (8 to 128 characters)')).toHaveValue('new-pass-22')
  })

  it('shows the lockout message from the server after too many failures', async () => {
    mockFetch(jsonResponse({ detail: 'Too many incorrect attempts. Please try again later.' }, 429))
    renderPage()
    await fill('wrong-pass', 'new-pass-22', 'new-pass-22')
    await submit()

    expect(
      await screen.findByText('Too many incorrect attempts. Please try again later.'),
    ).toBeInTheDocument()
  })

  it('uses a friendly message for a generic validation error (422)', async () => {
    mockFetch(jsonResponse({ detail: [{ msg: 'bad' }] }, 422))
    renderPage()
    await fill('old-pass-1', 'new-pass-22', 'new-pass-22')
    await submit()

    expect(await screen.findByText('Please check the passwords and try again.')).toBeInTheDocument()
  })

  it('shows a generic message when the request fails without server text', async () => {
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
})
