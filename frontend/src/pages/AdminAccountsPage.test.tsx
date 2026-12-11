import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Outlet, Route } from 'react-router-dom'
import type { AdminOutletContext } from '../adminContext'
import { formatDateTime } from '../format'
import { emptyResponse, jsonResponse, lastCall, mockFetch } from '../test/http'
import { renderRoutes } from '../test/render'
import AdminAccountsPage from './AdminAccountsPage'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const ME = {
  id: 1, admin_id: 'ADMIN1', full_name: 'Test Admin', role_name: 'Administrator',
  is_active: true, last_login_at: '2026-03-10T09:00:00Z', created_at: '2026-01-01T00:00:00Z',
  active_ticket_count: 0,
}
const ASHA = {
  id: 2, admin_id: 'ASHA', full_name: 'Asha Rao', role_name: 'Administrator',
  is_active: true, last_login_at: null, created_at: '2026-02-01T00:00:00Z',
  active_ticket_count: 2,
}
const OLDTIMER = {
  id: 3, admin_id: 'OLDTIMER', full_name: 'Ravi Old', role_name: 'Administrator',
  is_active: false, last_login_at: null, created_at: '2026-02-01T00:00:00Z',
  active_ticket_count: 1,
}

// The page reads its context from the router outlet, as AdminLayout provides it
function renderPage(sessionExpired = vi.fn()) {
  const context: AdminOutletContext = {
    admin: { id: 1, admin_id: 'ADMIN1', full_name: 'Test Admin', role_name: 'Administrator', last_login_at: null },
    sessionExpired,
  }
  renderRoutes(
    <Route element={<Outlet context={context} />}>
      <Route path="/admin/accounts" element={<AdminAccountsPage />} />
    </Route>,
    { route: '/admin/accounts' },
  )
  return { sessionExpired }
}

// The table is the desktop view; the cards repeat the same data for phones
function table() {
  return screen.getByRole('table')
}

// Finds a table row by administrator ID, which does not change while a row is edited
function rowFor(adminId: string): HTMLElement {
  const row = within(table())
    .getAllByRole('row')
    .find((r) => within(r).queryByText(adminId) !== null)
  if (!row) throw new Error(`No table row for ${adminId}`)
  return row
}

// The submit button of the open reset form (the row also has a "Reset password" button)
function resetSubmitButton() {
  const form = within(table()).getByLabelText('Confirm new password').closest('form') as HTMLElement
  return within(form).getByRole('button', { name: 'Reset password' })
}

describe('AdminAccountsPage: loading and errors', () => {
  it('shows a loading state, then the list with its counts', async () => {
    mockFetch(jsonResponse([ME, ASHA, OLDTIMER]))
    renderPage()
    expect(screen.getByText('Loading administrators...')).toBeInTheDocument()
    expect(await screen.findByText('3 administrators, 2 active.')).toBeInTheDocument()
  })

  it('says so when there are no administrators', async () => {
    mockFetch(jsonResponse([]))
    renderPage()
    expect(await screen.findByText('No administrators yet')).toBeInTheDocument()
  })

  it('shows an error when the list cannot be loaded', async () => {
    mockFetch(jsonResponse({ detail: 'Server down' }, 500))
    renderPage()
    expect(
      await screen.findByText('Unable to load administrators. Please try again.'),
    ).toBeInTheDocument()
  })

  it('ends the session when the list request says 401', async () => {
    mockFetch(jsonResponse({ detail: 'Not authenticated' }, 401))
    const { sessionExpired } = renderPage()
    await vi.waitFor(() => expect(sessionExpired).toHaveBeenCalledTimes(1))
  })
})

describe('AdminAccountsPage: the list', () => {
  it('shows Active and Inactive as text labels', async () => {
    mockFetch(jsonResponse([ASHA, OLDTIMER]))
    renderPage()
    await screen.findByRole('table')
    expect(within(rowFor('ASHA')).getByText('Active')).toBeInTheDocument()
    expect(within(rowFor('OLDTIMER')).getByText('Inactive')).toBeInTheDocument()
  })

  it('marks your own account with a "You" badge', async () => {
    mockFetch(jsonResponse([ME, ASHA]))
    renderPage()
    await screen.findByRole('table')
    expect(within(rowFor('ADMIN1')).getByText('You')).toBeInTheDocument()
    expect(within(rowFor('ASHA')).queryByText('You')).not.toBeInTheDocument()
  })

  it('shows active tickets, and notes when an inactive admin still has some', async () => {
    mockFetch(jsonResponse([ASHA, OLDTIMER]))
    renderPage()
    await screen.findByRole('table')
    expect(within(rowFor('ASHA')).getByText('2')).toBeInTheDocument()
    expect(within(rowFor('OLDTIMER')).getByText('1 (still assigned)')).toBeInTheDocument()
  })

  it('shows the last sign-in time, or "Never" when there has been none', async () => {
    mockFetch(jsonResponse([ME, ASHA]))
    renderPage()
    await screen.findByRole('table')
    expect(within(rowFor('ADMIN1')).getByText(formatDateTime(ME.last_login_at))).toBeInTheDocument()
    expect(within(rowFor('ASHA')).getByText('Never')).toBeInTheDocument()
  })

  it('does not let you deactivate or reset your own account', async () => {
    mockFetch(jsonResponse([ME, ASHA]))
    renderPage()
    await screen.findByRole('table')
    const mine = rowFor('ADMIN1')
    expect(within(mine).getByRole('button', { name: 'Deactivate' })).toBeDisabled()
    expect(within(mine).getByRole('button', { name: 'Reset password' })).toBeDisabled()
    expect(within(rowFor('ASHA')).getByRole('button', { name: 'Deactivate' })).toBeEnabled()
  })
})

describe('AdminAccountsPage: adding an administrator', () => {
  it('keeps "Add administrator" disabled until all four fields are filled', async () => {
    mockFetch(jsonResponse([]))
    renderPage()
    await screen.findByText('No administrators yet')
    const button = screen.getByRole('button', { name: 'Add administrator' })
    expect(button).toBeDisabled()

    await userEvent.type(screen.getByLabelText('Administrator ID'), 'PRIYA.N')
    await userEvent.type(screen.getByLabelText('Full name'), 'Priya Nair')
    await userEvent.type(screen.getByLabelText('Initial password'), 'Passw0rd-1')
    expect(button).toBeDisabled()

    await userEvent.type(screen.getByLabelText('Confirm password'), 'Passw0rd-1')
    expect(button).toBeEnabled()
  })

  it('refuses mismatched passwords without sending anything', async () => {
    const fetchMock = mockFetch(jsonResponse([]))
    renderPage()
    await screen.findByText('No administrators yet')
    await userEvent.type(screen.getByLabelText('Administrator ID'), 'PRIYA.N')
    await userEvent.type(screen.getByLabelText('Full name'), 'Priya Nair')
    await userEvent.type(screen.getByLabelText('Initial password'), 'Passw0rd-1')
    await userEvent.type(screen.getByLabelText('Confirm password'), 'Passw0rd-2')
    await userEvent.click(screen.getByRole('button', { name: 'Add administrator' }))

    expect(await screen.findByText('The passwords do not match.')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('sends the trimmed ID and name, shows a notice, adds the row and clears the form', async () => {
    const created = { ...ASHA, id: 4, admin_id: 'PRIYA.N', full_name: 'Priya Nair', active_ticket_count: 0 }
    const fetchMock = mockFetch(jsonResponse([ME]), jsonResponse(created, 201))
    renderPage()
    await screen.findByRole('table')

    await userEvent.type(screen.getByLabelText('Administrator ID'), '  PRIYA.N  ')
    await userEvent.type(screen.getByLabelText('Full name'), '  Priya Nair  ')
    await userEvent.type(screen.getByLabelText('Initial password'), 'Passw0rd-1')
    await userEvent.type(screen.getByLabelText('Confirm password'), 'Passw0rd-1')
    await userEvent.click(screen.getByRole('button', { name: 'Add administrator' }))

    expect(await screen.findByText(/Priya Nair \(PRIYA\.N\) was added/)).toBeInTheDocument()
    expect(within(rowFor('PRIYA.N')).getByText('Priya Nair')).toBeInTheDocument()

    const call = lastCall(fetchMock, 1)
    expect(call.method).toBe('POST')
    expect(call.url).toBe('/api/admin/admins')
    expect(call.json).toEqual({ admin_id: 'PRIYA.N', full_name: 'Priya Nair', password: 'Passw0rd-1' })
    expect(screen.getByLabelText('Administrator ID')).toHaveValue('')
    expect(screen.getByLabelText('Initial password')).toHaveValue('')
  })

  it('shows the server message for a duplicate ID and keeps what was typed', async () => {
    mockFetch(jsonResponse([ME]), jsonResponse({ detail: 'This administrator ID is already in use' }, 409))
    renderPage()
    await screen.findByRole('table')
    await userEvent.type(screen.getByLabelText('Administrator ID'), 'admin1')
    await userEvent.type(screen.getByLabelText('Full name'), 'Copy Cat')
    await userEvent.type(screen.getByLabelText('Initial password'), 'Passw0rd-1')
    await userEvent.type(screen.getByLabelText('Confirm password'), 'Passw0rd-1')
    await userEvent.click(screen.getByRole('button', { name: 'Add administrator' }))

    expect(await screen.findByText('This administrator ID is already in use')).toBeInTheDocument()
    expect(screen.getByLabelText('Administrator ID')).toHaveValue('admin1')
  })

  it('uses a friendly message for a generic validation error', async () => {
    mockFetch(jsonResponse([ME]), jsonResponse({ detail: [{ msg: 'bad' }] }, 422))
    renderPage()
    await screen.findByRole('table')
    await userEvent.type(screen.getByLabelText('Administrator ID'), 'bad/id')
    await userEvent.type(screen.getByLabelText('Full name'), 'Bad Id')
    await userEvent.type(screen.getByLabelText('Initial password'), 'Passw0rd-1')
    await userEvent.type(screen.getByLabelText('Confirm password'), 'Passw0rd-1')
    await userEvent.click(screen.getByRole('button', { name: 'Add administrator' }))

    expect(await screen.findByText('Please check the details and try again.')).toBeInTheDocument()
  })
})

describe('AdminAccountsPage: renaming', () => {
  it('saves the trimmed new name', async () => {
    const fetchMock = mockFetch(jsonResponse([ASHA]), jsonResponse({ ...ASHA, full_name: 'Asha Rao-Nair' }))
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('ASHA')).getByRole('button', { name: 'Rename' }))
    const input = within(rowFor('ASHA')).getByLabelText('Full name')
    await userEvent.clear(input)
    await userEvent.type(input, '  Asha Rao-Nair  ')
    await userEvent.click(within(rowFor('ASHA')).getByRole('button', { name: 'Save' }))

    expect(await within(table()).findByText('Asha Rao-Nair')).toBeInTheDocument()
    const call = lastCall(fetchMock, 1)
    expect(call.method).toBe('PATCH')
    expect(call.url).toBe('/api/admin/admins/2')
    expect(call.json).toEqual({ full_name: 'Asha Rao-Nair' })
  })

  it('sends nothing when the name is unchanged, and just closes the edit', async () => {
    const fetchMock = mockFetch(jsonResponse([ASHA]))
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('ASHA')).getByRole('button', { name: 'Rename' }))
    await userEvent.click(within(rowFor('ASHA')).getByRole('button', { name: 'Save' }))

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(within(rowFor('ASHA')).queryByLabelText('Full name')).not.toBeInTheDocument()
  })

  it('Cancel keeps the old name and sends nothing', async () => {
    const fetchMock = mockFetch(jsonResponse([ASHA]))
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('ASHA')).getByRole('button', { name: 'Rename' }))
    await userEvent.type(within(rowFor('ASHA')).getByLabelText('Full name'), 'XYZ')
    await userEvent.click(within(rowFor('ASHA')).getByRole('button', { name: 'Cancel' }))

    expect(within(rowFor('ASHA')).getByText('Asha Rao')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('AdminAccountsPage: deactivating and reactivating', () => {
  it('does nothing when the confirmation is cancelled', async () => {
    const fetchMock = mockFetch(jsonResponse([ASHA]))
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('ASHA')).getByRole('button', { name: 'Deactivate' }))

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('warns about assigned tickets, then deactivates and shows Inactive', async () => {
    const fetchMock = mockFetch(jsonResponse([ASHA]), jsonResponse({ ...ASHA, is_active: false }))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('ASHA')).getByRole('button', { name: 'Deactivate' }))

    expect(window.confirm).toHaveBeenCalledWith(
      expect.stringContaining('They still have 2 active ticket(s) assigned'),
    )
    expect(await within(table()).findByText('Inactive')).toBeInTheDocument()
    const call = lastCall(fetchMock, 1)
    expect(call.method).toBe('POST')
    expect(call.url).toBe('/api/admin/admins/2/deactivate')
  })

  it('reactivates without asking for confirmation', async () => {
    const fetchMock = mockFetch(jsonResponse([OLDTIMER]), jsonResponse({ ...OLDTIMER, is_active: true }))
    const confirm = vi.spyOn(window, 'confirm')
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('OLDTIMER')).getByRole('button', { name: 'Reactivate' }))

    expect(await within(table()).findByText('Active')).toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
    expect(lastCall(fetchMock, 1).url).toBe('/api/admin/admins/3/reactivate')
  })

  it('shows the server message when the last active administrator cannot be deactivated', async () => {
    mockFetch(jsonResponse([ASHA]), jsonResponse({ detail: 'At least one administrator must stay active' }, 409))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('ASHA')).getByRole('button', { name: 'Deactivate' }))

    expect(await screen.findByText('At least one administrator must stay active')).toBeInTheDocument()
    expect(within(rowFor('ASHA')).getByText('Active')).toBeInTheDocument()
  })
})

describe('AdminAccountsPage: resetting another administrator\'s password', () => {
  it('refuses mismatched passwords without sending anything', async () => {
    const fetchMock = mockFetch(jsonResponse([ASHA]))
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('ASHA')).getByRole('button', { name: 'Reset password' }))
    await userEvent.type(within(table()).getByLabelText('New password for Asha Rao'), 'Newpass-123')
    await userEvent.type(within(table()).getByLabelText('Confirm new password'), 'Newpass-124')
    await userEvent.click(resetSubmitButton())

    expect(await screen.findByText('The passwords do not match.')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('sends the new password, shows a notice and closes the form', async () => {
    const fetchMock = mockFetch(jsonResponse([ASHA]), emptyResponse(204))
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('ASHA')).getByRole('button', { name: 'Reset password' }))
    await userEvent.type(within(table()).getByLabelText('New password for Asha Rao'), 'Newpass-123')
    await userEvent.type(within(table()).getByLabelText('Confirm new password'), 'Newpass-123')
    await userEvent.click(resetSubmitButton())

    expect(
      await screen.findByText(/Password reset for Asha Rao\. They were signed out everywhere/),
    ).toBeInTheDocument()
    const call = lastCall(fetchMock, 1)
    expect(call.url).toBe('/api/admin/admins/2/reset-password')
    expect(call.json).toEqual({ new_password: 'Newpass-123' })
    expect(within(table()).queryByLabelText('New password for Asha Rao')).not.toBeInTheDocument()
  })

  it('Cancel closes the form and sends nothing', async () => {
    const fetchMock = mockFetch(jsonResponse([ASHA]))
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('ASHA')).getByRole('button', { name: 'Reset password' }))
    await userEvent.click(within(table()).getByRole('button', { name: 'Cancel' }))

    expect(within(table()).queryByLabelText('New password for Asha Rao')).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
