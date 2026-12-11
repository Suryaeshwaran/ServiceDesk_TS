import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Outlet, Route, useLocation } from 'react-router-dom'
import type { AdminOutletContext } from '../adminContext'
import { jsonResponse } from '../test/http'
import { renderRoutes } from '../test/render'
import AdminReportsPage from './AdminReportsPage'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const TODAY = '2026-03-12'
const LOOKUPS = {
  categories: [{ id: 1, name: 'Hardware', is_active: true }],
  admins: [{ id: 1, admin_id: 'ADMIN1', full_name: 'Test Admin', is_active: true }],
}

type Override = Partial<Record<'summary' | 'workload' | 'count' | 'lookups', () => Response>>

function summaryFor(params: URLSearchParams) {
  const from = params.get('date_from') ?? '2026-03-06'
  const to = params.get('date_to') ?? TODAY
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1
  return {
    today: TODAY,
    date_from: from,
    date_to: to,
    days,
    created_total: 5,
    resolved_total: 2,
    avg_resolution_seconds: 7200,
    by_category: [{ group: 'Category', name: 'Hardware', created: 3, resolved: 1, active_now: 2, avg_resolution_seconds: 7200 }],
    by_priority: [{ group: 'Priority', name: 'High', created: 2, resolved: 0, active_now: 2, avg_resolution_seconds: null }],
    by_status: [{ group: 'Status', name: 'Open', created: 4, resolved: 0, active_now: 4, avg_resolution_seconds: null }],
  }
}

const WORKLOAD = {
  date_from: '2026-03-06',
  date_to: TODAY,
  days: 7,
  rows: [
    { admin_pk: 1, admin_id: 'ADMIN1', name: 'Test Admin', is_active: true, active_now: 2, resolved: 1, avg_resolution_seconds: 3600 },
    { admin_pk: null, admin_id: null, name: 'Unassigned', is_active: true, active_now: 1, resolved: 0, avg_resolution_seconds: null },
  ],
}

// A fake server that answers by URL, so the order of calls does not matter.
// The page reloads when the address changes, and every reload gets an answer.
function routedFetch(overrides: Override = {}, ticketCount = 3) {
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    const params = new URL(url, 'http://localhost').searchParams
    if (url.includes('/tickets/count')) {
      return overrides.count?.() ?? jsonResponse({ count: ticketCount, limit: 10000, date_from: '', date_to: '' })
    }
    if (url.includes('/reports/summary')) return overrides.summary?.() ?? jsonResponse(summaryFor(params))
    if (url.includes('/reports/workload')) return overrides.workload?.() ?? jsonResponse(WORKLOAD)
    if (url.includes('lookups')) return overrides.lookups?.() ?? jsonResponse(LOOKUPS)
    return jsonResponse({ detail: 'Not found' }, 404)
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

// Shows the address bar's query string so tests can check the range and filters
function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.search}</p>
}

function renderPage(route = '/admin/reports', sessionExpired = vi.fn()) {
  const context: AdminOutletContext = {
    admin: { id: 1, admin_id: 'ADMIN1', full_name: 'Test Admin', role_name: 'Administrator', last_login_at: null },
    sessionExpired,
  }
  renderRoutes(
    <Route element={<Outlet context={context} />}>
      <Route
        path="/admin/reports"
        element={
          <>
            <AdminReportsPage />
            <Where />
          </>
        }
      />
    </Route>,
    { route },
  )
  return { sessionExpired }
}

// The "Download CSV" buttons: summary and workload come first, the ticket export last
function ticketExportButton() {
  const buttons = screen.getAllByRole('button', { name: 'Download CSV' })
  return buttons[buttons.length - 1]
}

const RANGE = '/admin/reports?date_from=2026-03-06&date_to=2026-03-12'

describe('AdminReportsPage: loading and errors', () => {
  it('shows the summary numbers from the server', async () => {
    routedFetch()
    renderPage(RANGE)
    expect(await screen.findByRole('heading', { name: 'Summary' })).toBeInTheDocument()
    expect(screen.getByText('5')).toBeInTheDocument()
  })

  it('shows the readable range message from the server', async () => {
    const tooLong = () => jsonResponse({ detail: 'The date range can be at most 366 days' }, 422)
    routedFetch({ summary: tooLong, workload: tooLong })
    renderPage('/admin/reports?date_from=2024-01-01&date_to=2026-03-12')
    expect(await screen.findByText('The date range can be at most 366 days')).toBeInTheDocument()
  })

  it('shows a generic message when the reports cannot be loaded', async () => {
    const down = () => jsonResponse({ detail: 'Down' }, 500)
    routedFetch({ summary: down, workload: down })
    renderPage(RANGE)
    expect(await screen.findByText('Unable to load the reports. Please try again.')).toBeInTheDocument()
  })

  it('ends the session when the summary request says 401', async () => {
    const unauthorised = () => jsonResponse({ detail: 'Not authenticated' }, 401)
    routedFetch({ summary: unauthorised })
    const { sessionExpired } = renderPage(RANGE)
    await waitFor(() => expect(sessionExpired).toHaveBeenCalled())
  })
})

describe('AdminReportsPage: the summary', () => {
  it('shows the category, priority and status tables, then the workload table', async () => {
    routedFetch()
    renderPage(RANGE)
    await screen.findByRole('heading', { name: 'Summary' })
    const tables = screen.getAllByRole('table')
    expect(tables).toHaveLength(4)
    expect(within(tables[0]).getByText('Hardware')).toBeInTheDocument()
    expect(within(tables[1]).getByText('High')).toBeInTheDocument()
    expect(within(tables[2]).getByText('Open')).toBeInTheDocument()
  })

  it('shows a dash for an average time that is not known', async () => {
    routedFetch()
    renderPage(RANGE)
    await screen.findByRole('heading', { name: 'Summary' })
    const priority = screen.getAllByRole('table')[1]
    expect(within(priority).getByText('-')).toBeInTheDocument()
  })

  it('lists each administrator and the Unassigned row in the workload table', async () => {
    routedFetch()
    renderPage(RANGE)
    await screen.findByRole('heading', { name: 'Administrator workload' })
    const workload = screen.getAllByRole('table')[3]
    expect(within(workload).getByText('Test Admin')).toBeInTheDocument()
    expect(within(workload).getByText('Unassigned')).toBeInTheDocument()
  })
})

describe('AdminReportsPage: date range', () => {
  it('marks the preset that matches the address as pressed', async () => {
    routedFetch()
    renderPage(RANGE)
    await screen.findByRole('heading', { name: 'Summary' })
    expect(screen.getByRole('button', { name: 'Last 7 days' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('choosing a preset puts its dates in the address and reloads the report', async () => {
    const fn = routedFetch()
    renderPage(RANGE)
    await screen.findByRole('heading', { name: 'Summary' })
    await userEvent.click(screen.getByRole('button', { name: 'Last 30 days' }))

    expect(await screen.findByText('30 days:', { exact: false })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('date_from=2026-02-11')
    expect(screen.getByTestId('where')).toHaveTextContent('date_to=2026-03-12')
    expect(fn.mock.calls.some(([u]) => String(u).includes('/reports/summary?date_from=2026-02-11'))).toBe(true)
  })

  it('refuses a start date after the end date and sends nothing', async () => {
    const fn = routedFetch()
    renderPage(RANGE)
    await screen.findByRole('heading', { name: 'Summary' })
    const callsBefore = fn.mock.calls.length

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-03-20' } })

    expect(await screen.findByText('The start date must not be after the end date.')).toBeInTheDocument()
    expect(fn.mock.calls.length).toBe(callsBefore)
    expect(screen.getByTestId('where')).toHaveTextContent('date_from=2026-03-06')
  })

  it('"Reset" removes the dates from the address', async () => {
    routedFetch()
    renderPage(RANGE)
    await screen.findByRole('heading', { name: 'Summary' })
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }))

    expect(screen.getByTestId('where')).toHaveTextContent(/^$/)
  })
})

describe('AdminReportsPage: ticket export count', () => {
  it('says how many tickets match and enables the download', async () => {
    routedFetch({}, 3)
    renderPage(RANGE)
    expect(await screen.findByText('3 tickets match.')).toBeInTheDocument()
    expect(ticketExportButton()).toBeEnabled()
  })

  it('says when no tickets match and keeps the download off', async () => {
    routedFetch({}, 0)
    renderPage(RANGE)
    expect(await screen.findByText('No tickets match.')).toBeInTheDocument()
    expect(ticketExportButton()).toBeDisabled()
  })

  it('warns and keeps the download off when the count is above the limit', async () => {
    routedFetch({ count: () => jsonResponse({ count: 12000, limit: 10000, date_from: '', date_to: '' }) })
    renderPage(RANGE)
    expect(await screen.findByText(/tickets match, which is more than the limit/)).toBeInTheDocument()
    expect(ticketExportButton()).toBeDisabled()
  })
})

describe('AdminReportsPage: filters', () => {
  it('choosing a status puts it in the address and recounts with it', async () => {
    const fn = routedFetch({}, 3)
    renderPage(RANGE)
    await screen.findByText('3 tickets match.')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'Open')

    expect(screen.getByTestId('where')).toHaveTextContent('status=Open')
    await waitFor(() =>
      expect(
        fn.mock.calls.some(([u]) => String(u).includes('/tickets/count') && String(u).includes('status=Open')),
      ).toBe(true),
    )
  })

  it('"Clear filters" keeps the date range and removes the other filters', async () => {
    routedFetch({}, 3)
    renderPage('/admin/reports?date_from=2026-03-06&date_to=2026-03-12&priority=High')
    await screen.findByText('3 tickets match.')
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))

    expect(screen.getByTestId('where')).not.toHaveTextContent('priority=')
    expect(screen.getByTestId('where')).toHaveTextContent('date_from=2026-03-06')
  })

  it('has no "Clear filters" button when no filter is set', async () => {
    routedFetch({}, 3)
    renderPage(RANGE)
    await screen.findByText('3 tickets match.')
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument()
  })
})
