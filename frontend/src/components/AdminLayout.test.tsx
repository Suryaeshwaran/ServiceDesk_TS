import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Route } from 'react-router-dom'
import { useAdmin } from '../adminContext'
import { emptyResponse, jsonResponse, lastCall, mockFetch } from '../test/http'
import { Page, renderRoutes, renderWithRouter } from '../test/render'
import AdminLayout from './AdminLayout'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const ME = {
  id: 1,
  admin_id: 'ADMIN1',
  full_name: 'Test Admin',
  role_name: 'Administrator',
  last_login_at: null,
}

function Probe() {
  const { admin, sessionExpired } = useAdmin()
  return (
    <div>
      <p>Welcome {admin.admin_id}</p>
      <button onClick={sessionExpired}>Expire</button>
    </div>
  )
}

function renderAdmin(route = '/admin/dashboard') {
  return renderRoutes(
    <>
      <Route path="/admin" element={<Page name="Admin login page" />} />
      <Route element={<AdminLayout />}>
        <Route path="/admin/dashboard" element={<Probe />} />
        <Route path="/admin/tickets" element={<Page name="Tickets page" />} />
      </Route>
    </>,
    { route },
  )
}

describe('AdminLayout: who may see the admin pages', () => {
  it('checks the session with the cookie and shows a loading state first', async () => {
    const fetchMock = mockFetch(jsonResponse(ME))
    renderAdmin()
    expect(screen.getByRole('status')).toHaveTextContent('Loading')
    expect(screen.queryByText(/Welcome/)).not.toBeInTheDocument()

    expect(await screen.findByText('Welcome ADMIN1')).toBeInTheDocument()
    const call = lastCall(fetchMock, 0)
    expect(call.url).toBe('/api/admin/auth/me')
    expect(call.init.credentials).toBe('include')
  })

  it('sends a visitor without a session to the admin login page', async () => {
    mockFetch(jsonResponse({ detail: 'Not authenticated' }, 401))
    renderAdmin()
    expect(await screen.findByText('Admin login page')).toBeInTheDocument()
    expect(screen.queryByText(/Welcome/)).not.toBeInTheDocument()
  })

  it('does not reveal the pages when the session check fails for another reason', async () => {
    mockFetch(jsonResponse({ detail: 'boom' }, 500))
    renderAdmin()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to load your session. Please try again.',
    )
    expect(screen.queryByText(/Welcome/)).not.toBeInTheDocument()
    expect(screen.queryByText('Admin login page')).not.toBeInTheDocument()
  })

  it('shows the same message when the server cannot be reached', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    renderAdmin()
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load your session')
  })

  it('protects every admin page, not only the dashboard', async () => {
    mockFetch(jsonResponse({ detail: 'Not authenticated' }, 401))
    renderAdmin('/admin/tickets')
    expect(await screen.findByText('Admin login page')).toBeInTheDocument()
    expect(screen.queryByText('Tickets page')).not.toBeInTheDocument()
  })
})

describe('AdminLayout: signed in', () => {
  it('shows the administrator name and the whole navigation', async () => {
    mockFetch(jsonResponse(ME))
    renderAdmin()
    await screen.findByText('Welcome ADMIN1')

    expect(screen.getAllByText('Test Admin (ADMIN1)').length).toBeGreaterThan(0)
    const nav = screen.getByRole('navigation', { name: 'Admin' })
    const links = Array.from(nav.querySelectorAll('a')).map((a) => [a.textContent, a.getAttribute('href')])
    expect(links).toEqual([
      ['Dashboard', '/admin/dashboard'],
      ['Tickets', '/admin/tickets'],
      ['Reports', '/admin/reports'],
      ['Categories', '/admin/categories'],
      ['Admins', '/admin/admins'],
      ['Employees', '/admin/employees'],
      ['Audit Logs', '/admin/audit'],
    ])
    expect(screen.getByRole('link', { name: 'Change password' })).toHaveAttribute(
      'href',
      '/admin/account/password',
    )
  })

  it('marks only the current page in the navigation', async () => {
    mockFetch(jsonResponse(ME))
    renderAdmin('/admin/tickets')
    await screen.findByText('Tickets page')
    const nav = screen.getByRole('navigation', { name: 'Admin' })
    expect(within(nav).getByRole('link', { name: 'Tickets' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current')
  })

  it('lets a page send the user to the login page when a request returns 401', async () => {
    mockFetch(jsonResponse(ME))
    renderAdmin()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Expire' }))
    expect(await screen.findByText('Admin login page')).toBeInTheDocument()
  })

  it('log out calls the server, then shows the login page', async () => {
    const fetchMock = mockFetch(jsonResponse(ME), emptyResponse())
    renderAdmin()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Log out' }))

    expect(await screen.findByText('Admin login page')).toBeInTheDocument()
    const call = lastCall(fetchMock)
    expect([call.method, call.url]).toEqual(['POST', '/api/admin/auth/logout'])
    expect(call.headers['X-Requested-With']).toBe('ServiceDesk')
  })

  it('log out still leaves when the server request fails', async () => {
    mockFetch(jsonResponse(ME), jsonResponse({ detail: 'boom' }, 500))
    renderAdmin()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Log out' }))
    expect(await screen.findByText('Admin login page')).toBeInTheDocument()
  })

  it('has a theme toggle', async () => {
    mockFetch(jsonResponse(ME))
    renderAdmin()
    expect(await screen.findByRole('button', { name: 'Switch to dark mode' })).toBeInTheDocument()
  })
})

describe('AdminLayout: phone menu', () => {
  it('opens a menu with the same links and closes it after choosing one', async () => {
    mockFetch(jsonResponse(ME))
    renderAdmin()
    const user = userEvent.setup()
    await screen.findByText('Welcome ADMIN1')

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Test Admin (ADMIN1)')).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'Tickets' })).toHaveAttribute('href', '/admin/tickets')
    expect(within(dialog).getByRole('link', { name: 'Change password' })).toBeInTheDocument()

    await user.click(within(dialog).getByRole('link', { name: 'Tickets' }))
    expect(await screen.findByText('Tickets page')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})

describe('useAdmin', () => {
  it('refuses to work outside the admin layout', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // useOutletContext gives undefined here, so reading admin fails
    expect(() => renderWithRouter(<Probe />)).toThrow()
  })
})
