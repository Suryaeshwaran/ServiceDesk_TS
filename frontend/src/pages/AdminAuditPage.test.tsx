import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Outlet, Route, useLocation } from 'react-router-dom'
import type { AdminOutletContext } from '../adminContext'
import { jsonResponse, lastCall, mockFetch } from '../test/http'
import { renderRoutes } from '../test/render'
import AdminAuditPage from './AdminAuditPage'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const FILTERS = {
  actions: ['login_failed', 'ticket_status_changed'],
  entity_types: ['admin_user', 'ticket'],
}
const LOOKUPS = {
  categories: [],
  admins: [{ id: 1, admin_id: 'ADMIN1', full_name: 'Test Admin', is_active: true }],
}

const ENTRY_FAILED = {
  id: 10,
  created_at: '2026-03-10T09:00:00Z',
  action: 'login_failed',
  entity_type: 'admin_user',
  entity_id: 'GHOST',
  admin_id: null,
  actor: 'Not signed in (ID tried: GHOST)',
  details: null,
  ip_address: '10.0.0.5',
  user_agent: null,
}
const ENTRY_TICKET = {
  id: 11,
  created_at: '2026-03-11T09:00:00Z',
  action: 'ticket_status_changed',
  entity_type: 'ticket',
  entity_id: 'TKT-2026-000010',
  admin_id: 1,
  actor: 'Test Admin (ADMIN1)',
  details: { from: 'Open', to: 'In Progress' },
  ip_address: '10.0.0.1',
  user_agent: 'Mozilla/5.0 test',
}

function page(items: unknown[], total = items.length, pageNo = 1, pageSize = 50) {
  return { items, total, page: pageNo, page_size: pageSize }
}

// Shows the address bar's query string so tests can check the filters in the URL
function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.search}</p>
}

function renderPage(route = '/admin/audit', sessionExpired = vi.fn()) {
  const context: AdminOutletContext = {
    admin: { id: 1, admin_id: 'ADMIN1', full_name: 'Test Admin', role_name: 'Administrator', last_login_at: null },
    sessionExpired,
  }
  renderRoutes(
    <Route element={<Outlet context={context} />}>
      <Route
        path="/admin/audit"
        element={
          <>
            <AdminAuditPage />
            <Where />
          </>
        }
      />
      <Route path="/admin/tickets/:ticketNumber" element={<p>Ticket page</p>} />
    </Route>,
    { route },
  )
  return { sessionExpired }
}

// Loads the filter lists and the first page of results
function queueInitialLoad(...logPages: unknown[]) {
  return mockFetch(jsonResponse(FILTERS), jsonResponse(LOOKUPS), ...logPages.map((p) => jsonResponse(p)))
}

function table() {
  return screen.getByRole('table')
}

describe('AdminAuditPage: loading and errors', () => {
  it('shows a loading state, then the entries and their count', async () => {
    queueInitialLoad(page([ENTRY_FAILED, ENTRY_TICKET]))
    renderPage()
    expect(screen.getByText('Loading audit log...')).toBeInTheDocument()
    expect(await screen.findByText('Showing 1–2 of 2 entries')).toBeInTheDocument()
  })

  it('says so when no entries match the filters', async () => {
    queueInitialLoad(page([], 0))
    renderPage()
    expect(await screen.findByText('No entries match these filters.')).toBeInTheDocument()
  })

  it('shows the server message for a readable 422 error', async () => {
    mockFetch(
      jsonResponse(FILTERS),
      jsonResponse(LOOKUPS),
      jsonResponse({ detail: 'The start date must not be after the end date' }, 422),
    )
    renderPage('/admin/audit?date_from=2026-03-12&date_to=2026-03-01')
    expect(
      await screen.findByText('The start date must not be after the end date'),
    ).toBeInTheDocument()
  })

  it('shows a friendly message for a generic 422 error', async () => {
    mockFetch(jsonResponse(FILTERS), jsonResponse(LOOKUPS), jsonResponse({ detail: [{ msg: 'x' }] }, 422))
    renderPage('/admin/audit?page=0')
    expect(
      await screen.findByText('Some of the filters in the address are not valid.'),
    ).toBeInTheDocument()
  })

  it('shows a generic error when the log cannot be loaded', async () => {
    mockFetch(jsonResponse(FILTERS), jsonResponse(LOOKUPS), jsonResponse({ detail: 'Down' }, 500))
    renderPage()
    expect(
      await screen.findByText('Unable to load the audit log. Please try again.'),
    ).toBeInTheDocument()
  })

  it('ends the session when the log request says 401', async () => {
    mockFetch(jsonResponse(FILTERS), jsonResponse(LOOKUPS), jsonResponse({ detail: 'Not authenticated' }, 401))
    const { sessionExpired } = renderPage()
    await vi.waitFor(() => expect(sessionExpired).toHaveBeenCalled())
  })
})

describe('AdminAuditPage: the entries', () => {
  it('shows the action as readable text with the actor', async () => {
    queueInitialLoad(page([ENTRY_FAILED]))
    renderPage()
    await screen.findByText('Showing 1–1 of 1 entries')
    expect(within(table()).getByText('Login failed')).toBeInTheDocument()
    expect(within(table()).getByText('Not signed in (ID tried: GHOST)')).toBeInTheDocument()
  })

  it('links ticket entities to the ticket page', async () => {
    queueInitialLoad(page([ENTRY_TICKET]))
    renderPage()
    await screen.findByText('Showing 1–1 of 1 entries')
    expect(
      within(table()).getByRole('link', { name: 'TKT-2026-000010' }),
    ).toHaveAttribute('href', '/admin/tickets/TKT-2026-000010')
  })

  it('does not link non-ticket entities', async () => {
    queueInitialLoad(page([ENTRY_FAILED]))
    renderPage()
    await screen.findByText('Showing 1–1 of 1 entries')
    expect(within(table()).queryByRole('link', { name: 'GHOST' })).not.toBeInTheDocument()
    expect(within(table()).getByText('GHOST')).toBeInTheDocument()
  })

  it('shows the IP address, or a dash when there is none', async () => {
    queueInitialLoad(page([ENTRY_TICKET, { ...ENTRY_FAILED, ip_address: null }]))
    renderPage()
    await screen.findByText('Showing 1–2 of 2 entries')
    expect(within(table()).getByText('10.0.0.1')).toBeInTheDocument()
    // The row for GHOST has no IP; its IP cell (5th column) shows a dash
    const ghostRow = within(table()).getByText('GHOST').closest('tr') as HTMLElement
    expect(within(ghostRow).getAllByRole('cell')[4]).toHaveTextContent('-')
  })

  it('hides the details behind a "View" toggle', async () => {
    queueInitialLoad(page([ENTRY_TICKET]))
    renderPage()
    await screen.findByText('Showing 1–1 of 1 entries')
    expect(screen.getAllByText('View').length).toBeGreaterThan(0)
    expect(within(table()).getByText(/"to": "In Progress"/)).toBeInTheDocument()
    expect(within(table()).getByText(/Browser: Mozilla\/5\.0 test/)).toBeInTheDocument()
  })

  it('shows a dash in the details column when there is nothing to show', async () => {
    queueInitialLoad(page([ENTRY_FAILED]))
    renderPage()
    await screen.findByText('Showing 1–1 of 1 entries')
    expect(within(table()).getByText('-')).toBeInTheDocument()
  })
})

describe('AdminAuditPage: filters and the address bar', () => {
  it('fills the action list from the server, with readable labels', async () => {
    queueInitialLoad(page([]))
    renderPage()
    await screen.findByText('No entries match these filters.')
    const select = screen.getByRole('combobox', { name: 'Action' })
    expect(within(select).getByRole('option', { name: 'Login failed' })).toBeInTheDocument()
    expect(within(select).getByRole('option', { name: 'All actions' })).toBeInTheDocument()
  })

  it('choosing an action puts it in the address and asks the server for it', async () => {
    const fetchMock = queueInitialLoad(page([]), page([ENTRY_FAILED]))
    renderPage()
    await screen.findByText('No entries match these filters.')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Action' }), 'login_failed')

    expect(await screen.findByText('Showing 1–1 of 1 entries')).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('?action=login_failed')
    expect(lastCall(fetchMock, -1).url).toBe('/api/admin/audit?action=login_failed')
  })

  it('a filter change goes back to page 1', async () => {
    const fetchMock = queueInitialLoad(page([]), page([]))
    renderPage('/admin/audit?page=3')
    await screen.findByText('No entries match these filters.')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Entity type' }), 'ticket')

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4))
    expect(screen.getByTestId('where')).not.toHaveTextContent('page=')
    expect(lastCall(fetchMock, -1).url).toBe('/api/admin/audit?entity_type=ticket')
  })

  it('search sends the typed text, trimmed, as q', async () => {
    const fetchMock = queueInitialLoad(page([]), page([]))
    renderPage()
    await screen.findByText('No entries match these filters.')
    await userEvent.type(screen.getByRole('searchbox'), '  ADMIN1  ')
    await userEvent.click(screen.getByRole('button', { name: 'Search' }))

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4))
    expect(lastCall(fetchMock, -1).url).toBe('/api/admin/audit?q=ADMIN1')
  })

  it('"Clear filters" appears only when a filter is set, and empties the address', async () => {
    queueInitialLoad(page([]), page([]))
    renderPage('/admin/audit?action=login_failed')
    await screen.findByText('No entries match these filters.')
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))

    expect(screen.getByTestId('where')).toHaveTextContent(/^$/)
  })

  it('has no "Clear filters" button when nothing is filtered', async () => {
    queueInitialLoad(page([]))
    renderPage()
    await screen.findByText('No entries match these filters.')
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument()
  })
})

describe('AdminAuditPage: paging', () => {
  it('shows the page position and disables Previous on page 1', async () => {
    // One entry per page, three pages in total, so the item count matches the page size
    queueInitialLoad(page([ENTRY_FAILED], 3, 1, 1))
    renderPage()
    await screen.findByText('Showing 1–1 of 3 entries')
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled()
  })

  it('Next loads the next page and keeps the filters', async () => {
    const fetchMock = queueInitialLoad(page([ENTRY_FAILED], 120, 1, 50), page([ENTRY_TICKET], 120, 2, 50))
    renderPage('/admin/audit?action=login_failed')
    await screen.findByText('Page 1 of 3')
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))

    expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument()
    expect(lastCall(fetchMock, -1).url).toBe('/api/admin/audit?action=login_failed&page=2')
  })

  it('disables Next on the last page', async () => {
    queueInitialLoad(page([ENTRY_FAILED], 60, 2, 50))
    renderPage('/admin/audit?page=2')
    await screen.findByText('Page 2 of 2')
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
  })

  it('offers a way back to the first page when the requested page is empty', async () => {
    // The second response answers the refetch after "Go to the first page"
    queueInitialLoad(page([], 5, 9, 50), page([ENTRY_FAILED], 1, 1, 50))
    renderPage('/admin/audit?page=9')
    await screen.findByText('There are no entries on this page.')
    await userEvent.click(screen.getByRole('button', { name: 'Go to the first page' }))
    expect(screen.getByTestId('where')).not.toHaveTextContent('page=')
  })
})
