import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EmployeeContext } from '../employeeContext'
import { formatDateTime } from '../format'
import { jsonResponse, mockFetch } from '../test/http'
import { renderWithRouter } from '../test/render'
import MyTicketsPage from './MyTicketsPage'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const EMPLOYEE = { employee_id: 'WTL-999', full_name: 'Asha Rao', last_login_at: null }

const TICKETS = [
  {
    ticket_number: 'TKT-2026-000002',
    subject: 'Second ticket',
    category_name: 'Email',
    status: 'Resolved',
    priority: 'Low',
    created_at: '2026-03-11T09:30:00Z',
    updated_at: '2026-03-11T10:00:00Z',
  },
  {
    ticket_number: 'TKT-2026-000001',
    subject: 'Printer is jammed',
    category_name: 'Hardware',
    status: 'In Progress',
    priority: 'High',
    created_at: '2026-03-10T09:30:00Z',
    updated_at: '2026-03-10T09:30:00Z',
  },
]

function renderPage(sessionExpired = vi.fn()) {
  renderWithRouter(
    <EmployeeContext.Provider value={{ employee: EMPLOYEE, sessionExpired }}>
      <MyTicketsPage />
    </EmployeeContext.Provider>,
    { route: '/portal/tickets' },
  )
  return { sessionExpired }
}

describe('MyTicketsPage: loading and empty states', () => {
  it('shows a loading state while the tickets are fetched', async () => {
    mockFetch(jsonResponse(TICKETS))
    renderPage()
    expect(screen.getByText('Loading your tickets...')).toBeInTheDocument()
    expect(await screen.findAllByText('Printer is jammed')).not.toHaveLength(0)
  })

  it('shows the employee in the header', async () => {
    mockFetch(jsonResponse([]))
    renderPage()
    expect(await screen.findByText('Asha Rao (WTL-999)')).toBeInTheDocument()
  })

  it('says so and links to the new ticket form when there are no tickets', async () => {
    mockFetch(jsonResponse([]))
    renderPage()
    expect(
      await screen.findByText('You have not raised any tickets yet.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Raise your first ticket' })).toHaveAttribute(
      'href',
      '/portal/new',
    )
  })

  it('shows an error message when the list cannot be loaded', async () => {
    mockFetch(jsonResponse({ detail: 'Server down' }, 500))
    renderPage()
    expect(
      await screen.findByText('Unable to load your tickets. Please try again.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('You have not raised any tickets yet.')).not.toBeInTheDocument()
  })

  it('ends the session when the server says 401', async () => {
    mockFetch(jsonResponse({ detail: 'Not authenticated' }, 401))
    const { sessionExpired } = renderPage()
    await vi.waitFor(() => expect(sessionExpired).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('Unable to load your tickets. Please try again.')).not.toBeInTheDocument()
  })
})

describe('MyTicketsPage: the list', () => {
  it('lists every ticket with its number, subject, category, status and priority', async () => {
    mockFetch(jsonResponse(TICKETS))
    renderPage()
    await screen.findAllByText('Printer is jammed')

    // The table is shown at larger widths; check its rows
    const table = screen.getByRole('table')
    const rows = within(table).getAllByRole('row').slice(1) // skip header row
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByText('TKT-2026-000002')).toBeInTheDocument()
    expect(within(rows[0]).getByText('Second ticket')).toBeInTheDocument()
    expect(within(rows[0]).getByText('Email')).toBeInTheDocument()
    expect(within(rows[0]).getByText('Resolved')).toBeInTheDocument()
    expect(within(rows[0]).getByText('Low')).toBeInTheDocument()
  })

  it('keeps the server order (newest first from the API)', async () => {
    mockFetch(jsonResponse(TICKETS))
    renderPage()
    await screen.findByRole('table')
    const links = screen
      .getByRole('table')
      .querySelectorAll('tbody a')
    expect(Array.from(links).map((a) => a.textContent)).toEqual([
      'TKT-2026-000002',
      'TKT-2026-000001',
    ])
  })

  it('links each ticket number to its detail page', async () => {
    mockFetch(jsonResponse(TICKETS))
    renderPage()
    await screen.findByRole('table')
    expect(
      screen.getByRole('link', { name: 'TKT-2026-000001' }),
    ).toHaveAttribute('href', '/portal/tickets/TKT-2026-000001')
  })

  it('shows the raised date using the shared formatter', async () => {
    mockFetch(jsonResponse(TICKETS))
    renderPage()
    await screen.findByRole('table')
    expect(
      screen.getAllByText(formatDateTime(TICKETS[1].created_at)).length,
    ).toBeGreaterThan(0)
  })

  it('shows the same tickets as cards for small screens', async () => {
    mockFetch(jsonResponse(TICKETS))
    renderPage()
    await screen.findByRole('table')
    const cards = screen.getAllByRole('listitem')
    expect(cards).toHaveLength(2)
    expect(within(cards[0]).getByText('Second ticket')).toBeInTheDocument()
    expect(within(cards[0]).getByText(/Email/)).toBeInTheDocument()
  })

  it('has a button to raise a new ticket and one to go back', async () => {
    mockFetch(jsonResponse(TICKETS))
    renderPage()
    await screen.findByRole('table')
    expect(screen.getByRole('link', { name: 'Raise a new ticket' })).toHaveAttribute(
      'href',
      '/portal/new',
    )
    expect(screen.getByRole('link', { name: 'Back to portal' })).toHaveAttribute(
      'href',
      '/portal',
    )
  })
})
