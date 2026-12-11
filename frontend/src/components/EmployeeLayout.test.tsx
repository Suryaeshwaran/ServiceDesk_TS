import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Route } from 'react-router-dom'
import { useEmployee } from '../employeeContext'
import { emptyResponse, jsonResponse, lastCall, mockFetch } from '../test/http'
import { Page, renderRoutes, renderWithRouter } from '../test/render'
import EmployeeLayout from './EmployeeLayout'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const ME = { employee_id: 'WTL-999', full_name: 'Asha Rao', last_login_at: null }

// What a page inside the layout can read from the session
function Probe() {
  const { employee, sessionExpired } = useEmployee()
  return (
    <div>
      <p>Hello {employee.full_name}</p>
      <button onClick={sessionExpired}>Expire</button>
    </div>
  )
}

function renderPortal(route = '/portal') {
  return renderRoutes(
    <>
      <Route path="/" element={<Page name="Login page" />} />
      <Route element={<EmployeeLayout />}>
        <Route path="/portal" element={<Probe />} />
        <Route path="/portal/tickets" element={<Page name="Tickets page" />} />
      </Route>
    </>,
    { route },
  )
}

describe('EmployeeLayout: who may see the portal', () => {
  it('checks the session with the cookie and shows a loading state first', async () => {
    const fetchMock = mockFetch(jsonResponse(ME))
    renderPortal()
    expect(screen.getByRole('status')).toHaveTextContent('Loading')
    expect(screen.queryByText(/Hello/)).not.toBeInTheDocument()

    expect(await screen.findByText('Hello Asha Rao')).toBeInTheDocument()
    const call = lastCall(fetchMock, 0)
    expect(call.url).toBe('/api/employee/auth/me')
    expect(call.init.credentials).toBe('include')
  })

  it('sends a visitor without a session to the login page', async () => {
    mockFetch(jsonResponse({ detail: 'Not authenticated' }, 401))
    renderPortal()
    expect(await screen.findByText('Login page')).toBeInTheDocument()
    expect(screen.queryByText(/Hello/)).not.toBeInTheDocument()
  })

  it('does not reveal the portal when the session check fails for another reason', async () => {
    mockFetch(jsonResponse({ detail: 'boom' }, 500))
    renderPortal()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to load your session. Please try again.',
    )
    expect(screen.queryByText(/Hello/)).not.toBeInTheDocument()
    expect(screen.queryByText('Login page')).not.toBeInTheDocument()
  })

  it('shows the same message when the server cannot be reached', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    renderPortal()
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load your session')
  })

  it('protects every page under it, not only the home page', async () => {
    mockFetch(jsonResponse({ detail: 'Not authenticated' }, 401))
    renderPortal('/portal/tickets')
    expect(await screen.findByText('Login page')).toBeInTheDocument()
    expect(screen.queryByText('Tickets page')).not.toBeInTheDocument()
  })
})

describe('EmployeeLayout: signed in', () => {
  it('shows the Employee ID, the navigation and the page', async () => {
    mockFetch(jsonResponse(ME))
    renderPortal()
    await screen.findByText('Hello Asha Rao')

    expect(screen.getByText('WTL-999')).toHaveAttribute('title', 'Asha Rao')
    const nav = screen.getByRole('navigation', { name: 'Employee' })
    const links = Array.from(nav.querySelectorAll('a')).map((a) => [a.textContent, a.getAttribute('href')])
    expect(links).toEqual([
      ['Home', '/portal'],
      ['New ticket', '/portal/new'],
      ['My tickets', '/portal/tickets'],
      ['Change password', '/portal/account/password'],
    ])
  })

  it('marks only the current page in the navigation', async () => {
    mockFetch(jsonResponse(ME))
    renderPortal('/portal/tickets')
    await screen.findByText('Tickets page')
    expect(screen.getByRole('link', { name: 'My tickets' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current')
  })

  it('Home is not marked as current on other portal pages, and is on /portal', async () => {
    mockFetch(jsonResponse(ME))
    renderPortal('/portal')
    await screen.findByText('Hello Asha Rao')
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  })

  it('lets a page send the user to the login page when a request returns 401', async () => {
    mockFetch(jsonResponse(ME))
    renderPortal()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Expire' }))
    expect(await screen.findByText('Login page')).toBeInTheDocument()
  })

  it('log out calls the server, then shows the login page', async () => {
    const fetchMock = mockFetch(jsonResponse(ME), emptyResponse())
    renderPortal()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Log out' }))

    expect(await screen.findByText('Login page')).toBeInTheDocument()
    const call = lastCall(fetchMock)
    expect([call.method, call.url]).toEqual(['POST', '/api/employee/auth/logout'])
    expect(call.headers['X-Requested-With']).toBe('ServiceDesk')
  })

  it('log out still leaves the portal when the server request fails', async () => {
    mockFetch(jsonResponse(ME), jsonResponse({ detail: 'boom' }, 500))
    renderPortal()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Log out' }))
    expect(await screen.findByText('Login page')).toBeInTheDocument()
  })

  it('has a working theme toggle', async () => {
    mockFetch(jsonResponse(ME))
    renderPortal()
    expect(await screen.findByRole('button', { name: 'Switch to dark mode' })).toBeInTheDocument()
  })
})

describe('useEmployee', () => {
  it('refuses to work outside the portal layout', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => renderWithRouter(<Probe />)).toThrow(
      'useEmployee must be used inside the employee portal layout',
    )
  })
})

describe('EmployeeLayout: leaving early', () => {
  it('does nothing when the page is left before the session answer arrives', async () => {
    let finish: (r: Response) => void = () => {}
    const fetchMock = mockFetch()
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (finish = resolve)))
    const { unmount } = renderPortal()
    unmount()
    finish(jsonResponse({ detail: 'Not authenticated' }, 401))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
  })
})
