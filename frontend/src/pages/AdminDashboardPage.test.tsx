import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Outlet, Route } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminOutletContext } from '../adminContext'
import type { DashboardStatistics, DashboardSummary } from '../types/admin'
import { jsonResponse, mockFetch } from '../test/http'
import { Page, renderRoutes } from '../test/render'
import AdminDashboardPage from './AdminDashboardPage'

// Recharts needs a real browser size to draw, so the chart is replaced by a
// stand-in that only shows how many days it was given.
vi.mock('../components/DailyChart', () => ({
  default: ({ days }: { days: unknown[] }) => <div data-testid="daily-chart">{days.length} days</div>,
}))

const SUMMARY: DashboardSummary = {
  total: 12,
  by_status: { Open: 4, 'In Progress': 3, Pending: 1, Resolved: 2, Closed: 2 },
  active_by_priority: { Critical: 1, High: 2, Medium: 3, Low: 2 },
  unassigned: 5,
  assigned_to_me: 2,
}

// Dates are built from local parts, so the "raised ... ago" text does not depend on the time zone
const localIso = (d: number, h = 10) => new Date(2026, 11, d, h).toISOString()

const STATS: DashboardStatistics = {
  days: 30,
  start_date: '2026-11-11',
  end_date: '2026-12-10',
  created_total: 14,
  resolved_total: 9,
  avg_resolution_seconds: 5400,
  daily: [
    { day: '2026-12-08', created: 2, resolved: 0 },
    { day: '2026-12-09', created: 0, resolved: 0 },
    { day: '2026-12-10', created: 1, resolved: 3 },
  ],
  by_category: [
    { category_id: 1, name: 'Hardware', is_active: true, created: 8, active: 5 },
    { category_id: 2, name: 'Software', is_active: true, created: 6, active: 2 },
    { category_id: 3, name: 'Legacy', is_active: false, created: 0, active: 1 },
  ],
  workload: [
    { admin_id: 1, name: 'Test Admin', is_active: true, active_tickets: 4 },
    { admin_id: null, name: 'Unassigned', is_active: true, active_tickets: 3 },
    { admin_id: 2, name: 'Old Admin', is_active: false, active_tickets: 1 },
  ],
  oldest_active: [
    {
      ticket_number: 'TKT-2026-000001',
      subject: 'Printer broken',
      status: 'Open',
      priority: 'High',
      assigned_admin_name: null,
      created_at: localIso(7),
    },
    {
      ticket_number: 'TKT-2026-000002',
      subject: 'VPN down',
      status: 'In Progress',
      priority: 'Critical',
      assigned_admin_name: 'Test Admin',
      created_at: localIso(9),
    },
    {
      ticket_number: 'TKT-2026-000003',
      subject: 'New laptop',
      status: 'Pending',
      priority: 'Low',
      assigned_admin_name: 'Test Admin',
      created_at: localIso(10),
    },
  ],
}

const ME = { id: 1, admin_id: 'ADMIN1', full_name: 'Test Admin', role_name: 'Administrator', last_login_at: null }
const sessionExpired = vi.fn()

type Reply = () => Response | Promise<Response>

function mockApi({
  dashboard = () => jsonResponse(SUMMARY),
  stats = () => jsonResponse(STATS),
}: { dashboard?: Reply; stats?: (days: number) => Response | Promise<Response> } = {}) {
  const fetchMock = mockFetch()
  fetchMock.mockImplementation(async (input) => {
    const url = String(input)
    if (url === '/api/admin/dashboard') return dashboard()
    const match = /^\/api\/admin\/dashboard\/statistics\?days=(\d+)$/.exec(url)
    if (match) return stats(Number(match[1]))
    throw new Error(`Unexpected request: ${url}`)
  })
  return fetchMock
}

const statsUrls = (fetchMock: ReturnType<typeof mockFetch>) =>
  fetchMock.mock.calls.map(([url]) => String(url)).filter((u) => u.includes('statistics'))

function renderDashboard(route = '/admin/dashboard') {
  const context: AdminOutletContext = { admin: ME, sessionExpired }
  return renderRoutes(
    <>
      <Route element={<Outlet context={context} />}>
        <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
        <Route path="/admin/tickets" element={<Page name="Tickets list page" />} />
      </Route>
    </>,
    { route },
  )
}

const linkTo = (href: string) => {
  const found = screen.getAllByRole('link').find((a) => a.getAttribute('href') === href)
  if (!found) throw new Error(`No link to ${href}`)
  return found
}

const section = (title: string) => {
  const card = screen.getByRole('heading', { name: title }).closest('[data-slot="card"]')
  if (!(card instanceof HTMLElement)) throw new Error(`No section ${title}`)
  return within(card)
}

// The label of a statistics card; skips status badges that carry the same word
const statLabel = (name: string) => {
  const found = screen
    .getAllByText(name, { selector: 'span' })
    .find((el) => !el.closest('[data-slot="badge"]'))
  if (!found) throw new Error(`No statistic ${name}`)
  return found
}

async function loaded() {
  await screen.findByText('Created and resolved per day')
}

beforeEach(() => sessionExpired.mockClear())
afterEach(() => vi.unstubAllGlobals())

describe('AdminDashboardPage: summary', () => {
  it('shows a loading state first', async () => {
    mockApi()
    renderDashboard()
    expect(screen.getByRole('status')).toHaveTextContent('Loading dashboard...')
    await loaded()
  })

  it('shows the totals as links to the matching ticket lists', async () => {
    mockApi()
    renderDashboard()
    await loaded()
    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()

    expect(linkTo('/admin/tickets')).toHaveTextContent('12')
    expect(linkTo('/admin/tickets')).toHaveTextContent('Total tickets')
    expect(linkTo('/admin/tickets?status=Active&assignee=me')).toHaveTextContent('2')
    expect(linkTo('/admin/tickets?status=Active&assignee=me')).toHaveTextContent('Assigned to me')
    const unassigned = screen
      .getAllByRole('link')
      .filter((a) => a.getAttribute('href') === '/admin/tickets?status=Active&assignee=unassigned')
    expect(unassigned[0]).toHaveTextContent('5')
    expect(unassigned[0]).toHaveTextContent('Unassigned')
  })

  it('shows every status and priority with its count and link', async () => {
    mockApi()
    renderDashboard()
    await loaded()
    const statuses: [string, string][] = [['Open', '4'], ['In Progress', '3'], ['Pending', '1'], ['Resolved', '2'], ['Closed', '2']]
    for (const [name, count] of statuses) {
      const card = linkTo(`/admin/tickets?status=${encodeURIComponent(name).replace('%20', '+')}`)
      expect(card).toHaveTextContent(name)
      expect(card).toHaveTextContent(count)
    }
    const priorities: [string, string][] = [['Critical', '1'], ['High', '2'], ['Medium', '3'], ['Low', '2']]
    for (const [name, count] of priorities) {
      const card = linkTo(`/admin/tickets?status=Active&priority=${name}`)
      expect(card).toHaveTextContent(name)
      expect(card).toHaveTextContent(count)
    }
  })

  it('shows zero for a status the server did not mention', async () => {
    mockApi({ dashboard: () => jsonResponse({ ...SUMMARY, by_status: { Open: 1 }, active_by_priority: {} }) })
    renderDashboard()
    await loaded()
    expect(linkTo('/admin/tickets?status=Closed')).toHaveTextContent('0')
    expect(linkTo('/admin/tickets?status=Active&priority=Low')).toHaveTextContent('0')
  })

  it('opens the ticket list when a card is clicked', async () => {
    mockApi()
    renderDashboard()
    await loaded()
    await userEvent.setup().click(linkTo('/admin/tickets?status=Open'))
    expect(await screen.findByText('Tickets list page')).toBeInTheDocument()
  })

  it('sends an expired session back to login', async () => {
    mockApi({ dashboard: () => jsonResponse({ detail: 'Not authenticated' }, 401) })
    renderDashboard()
    await vi.waitFor(() => expect(sessionExpired).toHaveBeenCalledOnce())
    expect(screen.queryByText(/Please try again/)).not.toBeInTheDocument()
  })

  it('shows an error when the dashboard cannot be loaded', async () => {
    mockApi({ dashboard: () => jsonResponse({ detail: 'boom' }, 500) })
    renderDashboard()
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load the dashboard. Please try again.')
    expect(sessionExpired).not.toHaveBeenCalled()
  })
})

describe('AdminDashboardPage: statistics', () => {
  it('shows the period, totals and average time', async () => {
    const fetchMock = mockApi()
    renderDashboard()
    await loaded()
    expect(statsUrls(fetchMock)).toEqual(['/api/admin/dashboard/statistics?days=30'])
    expect(screen.getByText(/2026.* to .*2026, in the company timezone/)).toBeInTheDocument()
    const created = statLabel('Created').parentElement
    expect(created).toHaveTextContent('14')
    expect(statLabel('Resolved').parentElement).toHaveTextContent('9')
    expect(screen.getByText('Average time to resolve').parentElement).toHaveTextContent('1 h 30 min')
  })

  it('shows a dash when nothing has been resolved yet', async () => {
    mockApi({ stats: () => jsonResponse({ ...STATS, avg_resolution_seconds: null }) })
    renderDashboard()
    await loaded()
    expect(screen.getByText('Average time to resolve').parentElement).toHaveTextContent('-')
  })

  it('gives the chart every day and lists only the busy days in the table', async () => {
    mockApi()
    renderDashboard()
    await loaded()
    expect(screen.getByTestId('daily-chart')).toHaveTextContent('3 days')

    const rows = screen.getAllByRole('row').slice(1) // without the header row
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent(/8/)
    expect(rows[1]).toHaveTextContent(/10/)
    expect(within(rows[1]).getAllByRole('cell').map((c) => c.textContent).slice(1)).toEqual(['1', '3'])
    expect(screen.getByText('Days with no tickets are left out.')).toBeInTheDocument()
  })

  it('says so when no ticket was created or resolved', async () => {
    mockApi({ stats: () => jsonResponse({ ...STATS, daily: [{ day: '2026-12-10', created: 0, resolved: 0 }] }) })
    renderDashboard()
    await loaded()
    expect(screen.getByText('No tickets were created or resolved in this period.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('shows tickets by category with links, counts and the inactive note', async () => {
    mockApi()
    renderDashboard()
    await loaded()
    const box = section('Tickets by category')
    expect(box.getByRole('link', { name: 'Hardware' })).toHaveAttribute('href', '/admin/tickets?category_id=1')
    expect(box.getByRole('link', { name: 'Software' })).toHaveAttribute('href', '/admin/tickets?category_id=2')
    const items = box.getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('5 active now')
    expect(items[0]).toHaveTextContent('8')
    expect(items[2]).toHaveTextContent('1 active now, inactive category')
  })

  it('shows active tickets per administrator with links', async () => {
    mockApi()
    renderDashboard()
    await loaded()
    const box = section('Active tickets per administrator')
    expect(box.getByRole('link', { name: 'Test Admin' })).toHaveAttribute('href', '/admin/tickets?status=Active&assignee=1')
    expect(box.getByRole('link', { name: 'Unassigned' })).toHaveAttribute(
      'href',
      '/admin/tickets?status=Active&assignee=unassigned',
    )
    expect(box.getByRole('link', { name: 'Old Admin' })).toHaveAttribute('href', '/admin/tickets?status=Active&assignee=2')
    const items = box.getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('4')
    expect(items[2]).toHaveTextContent('inactive')
  })

  it('shows messages for empty lists', async () => {
    mockApi({ stats: () => jsonResponse({ ...STATS, by_category: [], workload: [], oldest_active: [] }) })
    renderDashboard()
    await loaded()
    expect(screen.getByText('No categories yet.')).toBeInTheDocument()
    expect(screen.getByText('No administrators.')).toBeInTheDocument()
    expect(screen.getByText('There are no active tickets.')).toBeInTheDocument()
  })

  it('lists the oldest active tickets with badges, owner and age', async () => {
    mockApi()
    renderDashboard()
    await loaded()
    const box = section('Oldest active tickets')
    const items = box.getAllByRole('listitem')
    expect(items).toHaveLength(3)

    expect(within(items[0]).getByRole('link', { name: 'TKT-2026-000001' })).toHaveAttribute(
      'href',
      '/admin/tickets/TKT-2026-000001',
    )
    expect(items[0]).toHaveTextContent('Printer broken')
    expect(items[0]).toHaveTextContent('Open')
    expect(items[0]).toHaveTextContent('High')
    expect(items[0]).toHaveTextContent('Unassigned')
    expect(items[0]).toHaveTextContent('raised 3 days ago')
    expect(items[1]).toHaveTextContent('Test Admin')
    expect(items[1]).toHaveTextContent('raised 1 day ago')
    expect(items[2]).toHaveTextContent('raised today')
  })
})

describe('AdminDashboardPage: period buttons', () => {
  it('starts with 30 days and marks it as chosen', async () => {
    mockApi()
    renderDashboard()
    await loaded()
    const group = screen.getByRole('group', { name: 'Period' })
    expect(within(group).getByRole('button', { name: 'Last 30 days' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(group).getByRole('button', { name: 'Last 7 days' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('loads the chosen period and goes back to 30', async () => {
    const fetchMock = mockApi()
    renderDashboard()
    await loaded()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'Last 7 days' }))
    await vi.waitFor(() => expect(statsUrls(fetchMock)).toContain('/api/admin/dashboard/statistics?days=7'))
    expect(screen.getByRole('button', { name: 'Last 7 days' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Last 30 days' }))
    await vi.waitFor(() => expect(statsUrls(fetchMock)).toHaveLength(3))
    expect(statsUrls(fetchMock).at(-1)).toBe('/api/admin/dashboard/statistics?days=30')
  })

  it('reads the period from the address', async () => {
    const fetchMock = mockApi()
    renderDashboard('/admin/dashboard?days=90')
    await loaded()
    expect(statsUrls(fetchMock)).toEqual(['/api/admin/dashboard/statistics?days=90'])
    expect(screen.getByRole('button', { name: 'Last 90 days' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('falls back to 30 days for a value that is not offered', async () => {
    const fetchMock = mockApi()
    renderDashboard('/admin/dashboard?days=5')
    await loaded()
    expect(statsUrls(fetchMock)).toEqual(['/api/admin/dashboard/statistics?days=30'])
  })

  it('keeps the old numbers on screen while a new period loads', async () => {
    let finish: (r: Response) => void = () => {}
    mockApi({
      stats: (days) =>
        days === 7
          ? new Promise<Response>((resolve) => (finish = resolve))
          : jsonResponse(STATS),
    })
    renderDashboard()
    await loaded()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Last 7 days' }))

    expect(statLabel('Created').parentElement).toHaveTextContent('14')
    finish(jsonResponse({ ...STATS, days: 7, created_total: 3 }))
    await vi.waitFor(() =>
      expect(statLabel('Created').parentElement).toHaveTextContent('3'),
    )
  })
})

describe('AdminDashboardPage: statistics problems', () => {
  it('shows an error under the summary when statistics fail', async () => {
    mockApi({ stats: () => jsonResponse({ detail: 'boom' }, 500) })
    renderDashboard()
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load statistics. Please try again.')
    expect(linkTo('/admin/tickets')).toHaveTextContent('12') // the summary is still there
  })

  it('sends an expired session back to login', async () => {
    mockApi({ stats: () => jsonResponse({ detail: 'Not authenticated' }, 401) })
    renderDashboard()
    await vi.waitFor(() => expect(sessionExpired).toHaveBeenCalledOnce())
  })
})
