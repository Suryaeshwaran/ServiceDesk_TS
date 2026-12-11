// frontend/src/pages/AdminTicketsPage.test.tsx
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  MemoryRouter,
  Outlet,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getLookups, getTickets } from '../api/adminPortal'
import { ApiError } from '../api/client'
import { formatDateTime } from '../format'
import type {
  AdminLookups,
  AdminPublic,
  AdminTicketPage,
  AdminTicketSummary,
} from '../types/admin'
import AdminTicketsPage from './AdminTicketsPage'

vi.mock('../api/adminPortal', () => ({
  getTickets: vi.fn(),
  getLookups: vi.fn(),
}))

const getTicketsMock = vi.mocked(getTickets)
const getLookupsMock = vi.mocked(getLookups)

// Must keep the same identity between renders: the page uses it in effect dependencies
const sessionExpired = vi.fn()

const admin: AdminPublic = {
  id: 1,
  admin_id: 'ADM001',
  full_name: 'Admin One',
  role_name: 'Admin',
  last_login_at: null,
}

function makeTicket(overrides: Partial<AdminTicketSummary> = {}): AdminTicketSummary {
  return {
    ticket_number: 'T-1001',
    subject: 'Printer is jammed',
    category_name: 'Hardware',
    status: 'Open',
    priority: 'High',
    requested_priority: 'High',
    employee_id: 'EMP001',
    employee_name: 'Asha Rao',
    assigned_admin_id: 1,
    assigned_admin_name: 'Admin One',
    created_at: '2026-12-01T09:30:00Z',
    updated_at: '2026-12-01T09:30:00Z',
    ...overrides,
  }
}

const ticketA = makeTicket()
const ticketB = makeTicket({
  ticket_number: 'T-1002',
  subject: 'VPN keeps disconnecting',
  category_name: 'Network',
  status: 'In Progress',
  priority: 'Critical',
  employee_id: 'EMP002',
  employee_name: 'Ravi Kumar',
  assigned_admin_id: null,
  assigned_admin_name: null,
  created_at: '2026-12-02T14:15:00Z',
})

function makePage(overrides: Partial<AdminTicketPage> = {}): AdminTicketPage {
  return {
    items: [ticketA, ticketB],
    total: 2,
    page: 1,
    page_size: 20,
    ...overrides,
  }
}

const lookups: AdminLookups = {
  categories: [
    { id: 1, name: 'Hardware', is_active: true },
    { id: 2, name: 'Legacy', is_active: false },
  ],
  admins: [
    { id: 1, admin_id: 'ADM001', full_name: 'Admin One', is_active: true },
    { id: 2, admin_id: 'ADM002', full_name: 'Admin Two', is_active: false },
  ],
}

function Layout() {
  const location = useLocation()
  return (
    <>
      <div data-testid="location-search">{location.search}</div>
      <Outlet context={{ admin, sessionExpired }} />
    </>
  )
}

function DetailStub() {
  const location = useLocation()
  return (
    <div>
      <p>Ticket detail page</p>
      <p data-testid="detail-state">{JSON.stringify(location.state)}</p>
    </div>
  )
}

function renderPage(url = '/admin/tickets') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/admin/tickets" element={<AdminTicketsPage />} />
          <Route path="/admin/tickets/:ticketNumber" element={<DetailStub />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

const currentSearch = () => screen.getByTestId('location-search').textContent

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

beforeEach(() => {
  vi.clearAllMocks()
  getTicketsMock.mockResolvedValue(makePage())
  getLookupsMock.mockResolvedValue(lookups)
})

describe('AdminTicketsPage: loading and results', () => {
  it('shows a loading state until the tickets arrive', async () => {
    const pending = deferred<AdminTicketPage>()
    getTicketsMock.mockReturnValue(pending.promise)
    renderPage()

    expect(screen.getByRole('status')).toHaveTextContent('Loading tickets...')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()

    pending.resolve(makePage())
    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('loads the tickets and the lookups on first render', async () => {
    renderPage()
    await screen.findByRole('table')
    expect(getTicketsMock).toHaveBeenCalledWith('')
    expect(getLookupsMock).toHaveBeenCalledTimes(1)
  })

  it('passes the address query string to the API', async () => {
    renderPage('/admin/tickets?status=Open&assignee=me')
    await screen.findByRole('table')
    expect(getTicketsMock).toHaveBeenCalledWith('status=Open&assignee=me')
  })

  it('lists the tickets in the table with all columns', async () => {
    renderPage()
    const table = within(await screen.findByRole('table'))

    for (const header of [
      'Ticket',
      'Subject',
      'Employee',
      'Category',
      'Status',
      'Priority',
      'Assigned to',
      'Raised',
    ]) {
      expect(table.getByRole('columnheader', { name: header })).toBeInTheDocument()
    }

    expect(table.getByRole('link', { name: 'T-1001' })).toBeInTheDocument()
    expect(table.getByText('Printer is jammed')).toBeInTheDocument()
    expect(table.getByText('EMP001')).toBeInTheDocument()
    expect(table.getByText('Asha Rao')).toBeInTheDocument()
    expect(table.getByText('Hardware')).toBeInTheDocument()
    expect(table.getByText('Open')).toBeInTheDocument()
    expect(table.getByText('High')).toBeInTheDocument()
    expect(table.getByText('Admin One')).toBeInTheDocument()
    expect(table.getByText(formatDateTime(ticketA.created_at))).toBeInTheDocument()

    expect(table.getByText('VPN keeps disconnecting')).toBeInTheDocument()
    expect(table.getByText('In Progress')).toBeInTheDocument()
    expect(table.getByText('Critical')).toBeInTheDocument()
  })

  it('shows "Unassigned" when a ticket has no assignee', async () => {
    renderPage()
    const table = within(await screen.findByRole('table'))
    expect(table.getByText('Unassigned')).toBeInTheDocument()
  })

  it('also renders the card list used on narrow screens', async () => {
    renderPage()
    await screen.findByRole('table')
    const cards = screen.getAllByRole('listitem')
    expect(cards).toHaveLength(2)
    expect(within(cards[0]).getByText('Printer is jammed')).toBeInTheDocument()
    expect(within(cards[1]).getByText(/Unassigned/)).toBeInTheDocument()
  })

  it('shows the range summary', async () => {
    renderPage()
    await screen.findByRole('table')
    expect(screen.getByText('Showing 1–2 of 2 tickets')).toBeInTheDocument()
  })

  it('shows the correct range on a later page', async () => {
    getTicketsMock.mockResolvedValue(makePage({ total: 45, page: 3, page_size: 20 }))
    renderPage('/admin/tickets?page=3')
    await screen.findByRole('table')
    expect(screen.getByText('Showing 41–45 of 45 tickets')).toBeInTheDocument()
  })
})

describe('AdminTicketsPage: empty and error states', () => {
  it('shows an empty state when no ticket matches', async () => {
    getTicketsMock.mockResolvedValue(makePage({ items: [], total: 0 }))
    renderPage('/admin/tickets?q=nothing')
    expect(await screen.findByText('No tickets match these filters.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByText(/Page \d+ of/)).not.toBeInTheDocument()
  })

  it('offers a way back to page 1 when the page is past the end', async () => {
    const user = userEvent.setup()
    getTicketsMock.mockImplementation(async (query) =>
      query.includes('page=9')
        ? makePage({ items: [], total: 5, page: 9 })
        : makePage({ total: 2 }),
    )
    renderPage('/admin/tickets?page=9&status=Open')

    expect(await screen.findByText('There are no tickets on this page.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Go to the first page' }))

    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(currentSearch()).toBe('?status=Open')
    expect(getTicketsMock).toHaveBeenLastCalledWith('status=Open')
  })

  it('shows a generic error when loading fails', async () => {
    getTicketsMock.mockRejectedValue(new ApiError(500, 'Request failed'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to load tickets. Please try again.',
    )
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('shows a generic error for a network failure', async () => {
    getTicketsMock.mockRejectedValue(new TypeError('Failed to fetch'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to load tickets. Please try again.',
    )
  })

  it('explains invalid filters on a 422', async () => {
    getTicketsMock.mockRejectedValue(new ApiError(422, 'Request failed'))
    renderPage('/admin/tickets?priority=Nope')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Some of the filters in the address are not valid.',
    )
  })

  it('calls sessionExpired on a 401 and shows no error', async () => {
    getTicketsMock.mockRejectedValue(new ApiError(401, 'Not authenticated'))
    renderPage()
    await waitFor(() => expect(sessionExpired).toHaveBeenCalled())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('calls sessionExpired when the lookups return 401', async () => {
    getLookupsMock.mockRejectedValue(new ApiError(401, 'Not authenticated'))
    renderPage()
    await waitFor(() => expect(sessionExpired).toHaveBeenCalled())
  })

  it('ignores a lookups failure that is not a 401', async () => {
    getLookupsMock.mockRejectedValue(new ApiError(500, 'Request failed'))
    renderPage()
    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(sessionExpired).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('AdminTicketsPage: filter controls', () => {
  it('fills the category and assignee dropdowns from the lookups', async () => {
    renderPage()
    await screen.findByRole('table')

    const category = await screen.findByRole('option', { name: 'Legacy (inactive)' })
    expect(category).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Hardware' })).toBeInTheDocument()

    expect(screen.getByRole('option', { name: 'Admin One' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Admin Two (inactive)' })).toBeInTheDocument()
  })

  it('offers all statuses, priorities and the fixed assignee choices', async () => {
    renderPage()
    await screen.findByRole('table')

    const status = within(screen.getByLabelText('Status'))
    expect(status.getByRole('option', { name: 'All statuses' })).toBeInTheDocument()
    expect(
      status.getByRole('option', { name: 'Active (not Resolved or Closed)' }),
    ).toBeInTheDocument()
    for (const s of ['Open', 'In Progress', 'Pending', 'Resolved', 'Closed']) {
      expect(status.getByRole('option', { name: s })).toBeInTheDocument()
    }

    const priority = within(screen.getByLabelText('Priority'))
    expect(priority.getByRole('option', { name: 'All priorities' })).toBeInTheDocument()
    for (const p of ['Critical', 'High', 'Medium', 'Low']) {
      expect(priority.getByRole('option', { name: p })).toBeInTheDocument()
    }

    const assignee = within(screen.getByLabelText('Assigned to'))
    expect(assignee.getByRole('option', { name: 'Anyone' })).toBeInTheDocument()
    expect(assignee.getByRole('option', { name: 'Me' })).toBeInTheDocument()
    expect(assignee.getByRole('option', { name: 'Unassigned' })).toBeInTheDocument()
  })

  it('starts with the filters taken from the address', async () => {
    renderPage(
      '/admin/tickets?status=Resolved&priority=Low&category_id=1&assignee=me&q=vpn',
    )
    await screen.findByRole('table')
    await screen.findByRole('option', { name: 'Hardware' })

    expect(screen.getByLabelText('Status')).toHaveValue('Resolved')
    expect(screen.getByLabelText('Priority')).toHaveValue('Low')
    expect(screen.getByLabelText('Category')).toHaveValue('1')
    expect(screen.getByLabelText('Assigned to')).toHaveValue('me')
    expect(screen.getByRole('searchbox')).toHaveValue('vpn')
  })

  it('changing the status reloads with that status', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('table')

    await user.selectOptions(screen.getByLabelText('Status'), 'In Progress')

    await waitFor(() => expect(getTicketsMock).toHaveBeenLastCalledWith('status=In+Progress'))
    expect(currentSearch()).toBe('?status=In+Progress')
  })

  it('can pick the "Active" status group', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('table')

    await user.selectOptions(screen.getByLabelText('Status'), 'Active')

    await waitFor(() => expect(getTicketsMock).toHaveBeenLastCalledWith('status=Active'))
  })

  it('changing the priority reloads with that priority', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('table')

    await user.selectOptions(screen.getByLabelText('Priority'), 'Critical')

    await waitFor(() => expect(getTicketsMock).toHaveBeenLastCalledWith('priority=Critical'))
  })

  it('changing the category sends the category id', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('table')
    await screen.findByRole('option', { name: 'Hardware' })

    await user.selectOptions(screen.getByLabelText('Category'), 'Hardware')

    await waitFor(() => expect(getTicketsMock).toHaveBeenLastCalledWith('category_id=1'))
  })

  it('changing the assignee to "Me" and to a named admin', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('table')
    await screen.findByRole('option', { name: 'Admin One' })

    await user.selectOptions(screen.getByLabelText('Assigned to'), 'Me')
    await waitFor(() => expect(getTicketsMock).toHaveBeenLastCalledWith('assignee=me'))

    await user.selectOptions(screen.getByLabelText('Assigned to'), 'Admin One')
    await waitFor(() => expect(getTicketsMock).toHaveBeenLastCalledWith('assignee=1'))
  })

  it('combines several filters', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('table')

    await user.selectOptions(screen.getByLabelText('Status'), 'Open')
    await user.selectOptions(screen.getByLabelText('Priority'), 'High')

    await waitFor(() =>
      expect(getTicketsMock).toHaveBeenLastCalledWith('status=Open&priority=High'),
    )
  })

  it('removes a filter from the address when set back to "All"', async () => {
    const user = userEvent.setup()
    renderPage('/admin/tickets?status=Open&priority=High')
    await screen.findByRole('table')

    await user.selectOptions(screen.getByLabelText('Status'), 'All statuses')

    await waitFor(() => expect(getTicketsMock).toHaveBeenLastCalledWith('priority=High'))
    expect(currentSearch()).toBe('?priority=High')
  })

  it('going back to page 1 whenever a filter changes', async () => {
    const user = userEvent.setup()
    getTicketsMock.mockResolvedValue(makePage({ total: 45, page: 2, page_size: 20 }))
    renderPage('/admin/tickets?page=2&status=Open')
    await screen.findByRole('table')

    await user.selectOptions(screen.getByLabelText('Priority'), 'High')

    await waitFor(() =>
      expect(getTicketsMock).toHaveBeenLastCalledWith('status=Open&priority=High'),
    )
    expect(currentSearch()).not.toContain('page=')
  })
})

describe('AdminTicketsPage: search', () => {
  it('searches on submit with the typed text trimmed', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('table')

    await user.type(screen.getByRole('searchbox'), '  printer  {enter}')

    await waitFor(() => expect(getTicketsMock).toHaveBeenLastCalledWith('q=printer'))
  })

  it('searches when the Search button is clicked', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('table')

    await user.type(screen.getByRole('searchbox'), 'vpn')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() => expect(getTicketsMock).toHaveBeenLastCalledWith('q=vpn'))
  })

  it('does not search while typing', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('table')
    getTicketsMock.mockClear()

    await user.type(screen.getByRole('searchbox'), 'vpn')

    expect(getTicketsMock).not.toHaveBeenCalled()
  })

  it('clears the search when an empty box is submitted', async () => {
    const user = userEvent.setup()
    renderPage('/admin/tickets?q=vpn')
    await screen.findByRole('table')

    await user.clear(screen.getByRole('searchbox'))
    await user.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() => expect(getTicketsMock).toHaveBeenLastCalledWith(''))
  })

  it('keeps the other filters and goes back to page 1', async () => {
    const user = userEvent.setup()
    getTicketsMock.mockResolvedValue(makePage({ total: 45, page: 2, page_size: 20 }))
    renderPage('/admin/tickets?page=2&status=Open')
    await screen.findByRole('table')

    await user.type(screen.getByRole('searchbox'), 'vpn{enter}')

    await waitFor(() =>
      expect(getTicketsMock).toHaveBeenLastCalledWith('status=Open&q=vpn'),
    )
  })

  it('shows the search text from the address in the box', async () => {
    renderPage('/admin/tickets?q=printer')
    await screen.findByRole('table')
    expect(screen.getByRole('searchbox')).toHaveValue('printer')
  })
})

describe('AdminTicketsPage: clear filters', () => {
  it('is hidden when no filter is applied', async () => {
    renderPage()
    await screen.findByRole('table')
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument()
  })

  it.each([
    ['status', '?status=Open'],
    ['priority', '?priority=High'],
    ['category', '?category_id=1'],
    ['assignee', '?assignee=me'],
    ['search', '?q=vpn'],
  ])('is shown when the %s filter is applied', async (_name, search) => {
    renderPage(`/admin/tickets${search}`)
    await screen.findByRole('table')
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument()
  })

  it('removes every filter, including the search box text', async () => {
    const user = userEvent.setup()
    renderPage('/admin/tickets?status=Open&priority=High&q=vpn&page=2')
    await screen.findByRole('table')

    await user.click(screen.getByRole('button', { name: 'Clear filters' }))

    await waitFor(() => expect(getTicketsMock).toHaveBeenLastCalledWith(''))
    expect(currentSearch()).toBe('')
    expect(screen.getByLabelText('Status')).toHaveValue('')
    expect(screen.getByLabelText('Priority')).toHaveValue('')
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument()
  })
})

describe('AdminTicketsPage: pagination', () => {
  it('shows the page number and disables Previous on the first page', async () => {
    getTicketsMock.mockResolvedValue(makePage({ total: 45, page: 1, page_size: 20 }))
    renderPage()
    await screen.findByRole('table')

    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled()
  })

  it('disables Next on the last page', async () => {
    getTicketsMock.mockResolvedValue(makePage({ total: 45, page: 3, page_size: 20 }))
    renderPage('/admin/tickets?page=3')
    await screen.findByRole('table')

    expect(screen.getByText('Page 3 of 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled()
  })

  it('shows "Page 1 of 1" and disables both buttons for a single page', async () => {
    renderPage()
    await screen.findByRole('table')

    expect(screen.getByText('Page 1 of 1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
  })

  it('Next goes to the following page and keeps the filters', async () => {
    const user = userEvent.setup()
    getTicketsMock.mockResolvedValue(makePage({ total: 45, page: 1, page_size: 20 }))
    renderPage('/admin/tickets?status=Open')
    await screen.findByRole('table')

    await user.click(screen.getByRole('button', { name: 'Next' }))

    await waitFor(() =>
      expect(getTicketsMock).toHaveBeenLastCalledWith('status=Open&page=2'),
    )
  })

  it('Previous from page 3 goes to page 2', async () => {
    const user = userEvent.setup()
    getTicketsMock.mockResolvedValue(makePage({ total: 45, page: 3, page_size: 20 }))
    renderPage('/admin/tickets?page=3')
    await screen.findByRole('table')

    await user.click(screen.getByRole('button', { name: 'Previous' }))

    await waitFor(() => expect(getTicketsMock).toHaveBeenLastCalledWith('page=2'))
  })

  it('Previous from page 2 drops the page parameter (page 1)', async () => {
    const user = userEvent.setup()
    getTicketsMock.mockResolvedValue(makePage({ total: 45, page: 2, page_size: 20 }))
    renderPage('/admin/tickets?page=2&status=Open')
    await screen.findByRole('table')

    await user.click(screen.getByRole('button', { name: 'Previous' }))

    await waitFor(() => expect(getTicketsMock).toHaveBeenLastCalledWith('status=Open'))
    expect(currentSearch()).toBe('?status=Open')
  })
})

describe('AdminTicketsPage: navigation to a ticket', () => {
  it('links each ticket to its detail page', async () => {
    renderPage()
    const table = within(await screen.findByRole('table'))
    expect(table.getByRole('link', { name: 'T-1001' })).toHaveAttribute(
      'href',
      '/admin/tickets/T-1001',
    )
    expect(table.getByRole('link', { name: 'T-1002' })).toHaveAttribute(
      'href',
      '/admin/tickets/T-1002',
    )
  })

  it('passes the current list query along so the detail page can come back', async () => {
    const user = userEvent.setup()
    renderPage('/admin/tickets?status=Open&page=2')
    const table = within(await screen.findByRole('table'))

    await user.click(table.getByRole('link', { name: 'T-1001' }))

    expect(await screen.findByText('Ticket detail page')).toBeInTheDocument()
    expect(JSON.parse(screen.getByTestId('detail-state').textContent ?? '')).toEqual({
      listQuery: 'status=Open&page=2',
    })
  })

  it('card links also open the ticket', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('table')

    const cards = screen.getAllByRole('listitem')
    await user.click(within(cards[0]).getByRole('link'))

    expect(await screen.findByText('Ticket detail page')).toBeInTheDocument()
  })
})

describe('AdminTicketsPage: reloading behaviour', () => {
  it('keeps the old results on screen while new ones load', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('table')

    const pending = deferred<AdminTicketPage>()
    getTicketsMock.mockReturnValue(pending.promise)

    await user.selectOptions(screen.getByLabelText('Priority'), 'Low')

    expect(within(screen.getByRole('table')).getByText('Printer is jammed')).toBeInTheDocument()
    expect(screen.queryByText('Loading tickets...')).not.toBeInTheDocument()

    pending.resolve(
      makePage({
        items: [makeTicket({ ticket_number: 'T-2000', subject: 'Low priority thing' })],
        total: 1,
      }),
    )

    expect(await screen.findByText('Low priority thing', { selector: 'td' })).toBeInTheDocument()
    expect(screen.queryByText('Printer is jammed')).not.toBeInTheDocument()
  })

  it('does not show a previous error as the new query loads', async () => {
    const user = userEvent.setup()
    getTicketsMock.mockRejectedValueOnce(new ApiError(500, 'Request failed'))
    renderPage()
    expect(await screen.findByRole('alert')).toBeInTheDocument()

    const pending = deferred<AdminTicketPage>()
    getTicketsMock.mockReturnValue(pending.promise)
    await user.selectOptions(screen.getByLabelText('Priority'), 'High')

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(screen.getByRole('status')).toHaveTextContent('Loading tickets...')

    pending.resolve(makePage())
    expect(await screen.findByRole('table')).toBeInTheDocument()
  })

  it('ignores a slow response for an older query', async () => {
    const user = userEvent.setup()
    const slow = deferred<AdminTicketPage>()
    getTicketsMock.mockImplementation((query) =>
      query === ''
        ? slow.promise
        : Promise.resolve(
            makePage({
              items: [makeTicket({ ticket_number: 'T-3000', subject: 'Newest result' })],
              total: 1,
            }),
          ),
    )
    renderPage()

    await user.selectOptions(screen.getByLabelText('Priority'), 'High')
    expect(await screen.findByText('Newest result', { selector: 'td' })).toBeInTheDocument()

    slow.resolve(makePage())
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(screen.getByText('Newest result', { selector: 'td' })).toBeInTheDocument()
    expect(screen.queryByText('Printer is jammed')).not.toBeInTheDocument()
  })
})
