// frontend/src/pages/AdminTicketDetailPage.test.tsx
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getLookups, getTicket } from '../api/adminPortal'
import { ApiError } from '../api/client'
import { formatDateTime } from '../format'
import type {
  AdminHistoryEntry,
  AdminLookups,
  AdminPublic,
  AdminTicketDetail,
  LookupAdmin,
} from '../types/admin'
import AdminTicketDetailPage from './AdminTicketDetailPage'

vi.mock('../api/adminPortal', () => ({
  getTicket: vi.fn(),
  getLookups: vi.fn(),
}))

// The three child sections have their own tests; here they are simple stand-ins
vi.mock('../components/AdminTicketControls', () => ({
  default: ({
    ticket,
    admins,
    onUpdated,
  }: {
    ticket: AdminTicketDetail
    admins: LookupAdmin[]
    onUpdated: (ticket: AdminTicketDetail) => void
  }) => (
    <div data-testid="controls">
      <span data-testid="controls-ticket">{ticket.ticket_number}</span>
      <span data-testid="controls-admins">{admins.map((a) => a.full_name).join('|')}</span>
      <button
        type="button"
        onClick={() =>
          onUpdated({
            ...ticket,
            subject: 'Updated subject',
            status: 'Resolved',
            resolution_notes: 'Replaced the roller',
            resolved_at: '2026-12-05T10:00:00Z',
          })
        }
      >
        Simulate update
      </button>
    </div>
  ),
}))

vi.mock('../components/AdminTicketComments', () => ({
  default: ({ ticketNumber }: { ticketNumber: string }) => (
    <div data-testid="comments">{ticketNumber}</div>
  ),
}))

vi.mock('../components/AdminTicketAttachments', () => ({
  default: ({ ticketNumber }: { ticketNumber: string }) => (
    <div data-testid="attachments">{ticketNumber}</div>
  ),
}))

const getTicketMock = vi.mocked(getTicket)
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

function makeTicket(overrides: Partial<AdminTicketDetail> = {}): AdminTicketDetail {
  return {
    ticket_number: 'T-1001',
    subject: 'Printer is jammed',
    description: 'Paper is stuck.\nSecond line of the description.',
    category_name: 'Hardware',
    requested_priority: 'High',
    priority: 'High',
    status: 'Open',
    resolution_notes: null,
    due_at: null,
    created_at: '2026-12-01T09:30:00Z',
    updated_at: '2026-12-02T11:45:00Z',
    resolved_at: null,
    closed_at: null,
    employee_id: 'EMP001',
    employee_name: 'Asha Rao',
    assigned_admin_id: 1,
    assigned_admin_name: 'Admin One',
    allowed_next_statuses: ['In Progress'],
    history: [],
    ...overrides,
  }
}

const lookups: AdminLookups = {
  categories: [{ id: 1, name: 'Hardware', is_active: true }],
  admins: [
    { id: 1, admin_id: 'ADM001', full_name: 'Admin One', is_active: true },
    { id: 2, admin_id: 'ADM002', full_name: 'Admin Two', is_active: true },
  ],
}

function Layout() {
  return (
    <>
      <Link to="/admin/tickets/T-2002">Go to T-2002</Link>
      <Outlet context={{ admin, sessionExpired }} />
    </>
  )
}

function ListStub() {
  const location = useLocation()
  return (
    <div>
      <p>Ticket list page</p>
      <p data-testid="list-search">{location.search}</p>
    </div>
  )
}

function renderPage(
  entry: string | { pathname: string; state?: unknown } = '/admin/tickets/T-1001',
) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/admin/tickets" element={<ListStub />} />
          <Route path="/admin/tickets/:ticketNumber" element={<AdminTicketDetailPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function history(overrides: Partial<AdminHistoryEntry>): AdminHistoryEntry {
  return {
    action: 'updated',
    field_name: null,
    old_value: null,
    new_value: null,
    actor_type: 'Admin',
    actor_name: 'Admin One',
    created_at: '2026-12-03T08:00:00Z',
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  getTicketMock.mockResolvedValue(makeTicket())
  getLookupsMock.mockResolvedValue(lookups)
})

describe('AdminTicketDetailPage: loading', () => {
  it('shows a loading state until the ticket arrives', async () => {
    const pending = deferred<AdminTicketDetail>()
    getTicketMock.mockReturnValue(pending.promise)
    renderPage()

    expect(screen.getByRole('status')).toHaveTextContent('Loading ticket...')
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument()

    pending.resolve(makeTicket())
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Printer is jammed')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('stays in the loading state until the lookups arrive too', async () => {
    const pendingLookups = deferred<AdminLookups>()
    getLookupsMock.mockReturnValue(pendingLookups.promise)
    renderPage()

    await waitFor(() => expect(getTicketMock).toHaveBeenCalled())
    expect(screen.getByRole('status')).toHaveTextContent('Loading ticket...')

    pendingLookups.resolve(lookups)
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
  })

  it('loads the ticket named in the address, and the lookups', async () => {
    renderPage('/admin/tickets/T-1001')
    await screen.findByRole('heading', { level: 1 })
    expect(getTicketMock).toHaveBeenCalledTimes(1)
    expect(getTicketMock).toHaveBeenCalledWith('T-1001')
    expect(getLookupsMock).toHaveBeenCalledTimes(1)
  })
})

describe('AdminTicketDetailPage: ticket content', () => {
  it('shows the ticket number, subject, status and priority in the header', async () => {
    renderPage()
    const title = await screen.findByRole('heading', { level: 1 })
    expect(title).toHaveTextContent('Printer is jammed')

    const header = title.parentElement as HTMLElement
    expect(within(header).getByText('T-1001')).toBeInTheDocument()
    expect(within(header).getByText('Open')).toBeInTheDocument()
    expect(within(header).getByText('High')).toBeInTheDocument()
  })

  it('shows the section headings', async () => {
    renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByRole('heading', { name: 'Details' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Description' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Activity' })).toBeInTheDocument()
  })

  it('shows the description text', async () => {
    renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByText(/Paper is stuck\./)).toHaveTextContent(
      'Paper is stuck. Second line of the description.',
    )
  })

  it('shows the details list', async () => {
    renderPage()
    await screen.findByRole('heading', { level: 1 })

    const dd = (label: string) =>
      screen.getByText(label, { selector: 'dt' }).nextElementSibling as HTMLElement

    expect(dd('Employee')).toHaveTextContent('EMP001 · Asha Rao')
    expect(dd('Category')).toHaveTextContent('Hardware')
    expect(dd('Assigned to')).toHaveTextContent('Admin One')
    expect(dd('Raised')).toHaveTextContent(formatDateTime('2026-12-01T09:30:00Z'))
    expect(dd('Last updated')).toHaveTextContent(formatDateTime('2026-12-02T11:45:00Z'))
  })

  it('shows "Unassigned" when nobody is assigned', async () => {
    getTicketMock.mockResolvedValue(
      makeTicket({ assigned_admin_id: null, assigned_admin_name: null }),
    )
    renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByText('Assigned to', { selector: 'dt' }).nextElementSibling).toHaveTextContent(
      'Unassigned',
    )
  })

  it('hides the Resolved and Closed details when they are empty', async () => {
    renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByText('Resolved', { selector: 'dt' })).not.toBeInTheDocument()
    expect(screen.queryByText('Closed', { selector: 'dt' })).not.toBeInTheDocument()
  })

  it('shows the Resolved and Closed dates when they are set', async () => {
    getTicketMock.mockResolvedValue(
      makeTicket({
        status: 'Closed',
        resolved_at: '2026-12-04T10:00:00Z',
        closed_at: '2026-12-05T12:30:00Z',
      }),
    )
    renderPage()
    await screen.findByRole('heading', { level: 1 })

    expect(screen.getByText('Resolved', { selector: 'dt' }).nextElementSibling).toHaveTextContent(
      formatDateTime('2026-12-04T10:00:00Z'),
    )
    expect(screen.getByText('Closed', { selector: 'dt' }).nextElementSibling).toHaveTextContent(
      formatDateTime('2026-12-05T12:30:00Z'),
    )
  })

  it('hides the Resolution section when there are no resolution notes', async () => {
    renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByRole('heading', { name: 'Resolution' })).not.toBeInTheDocument()
  })

  it('shows the Resolution section when there are resolution notes', async () => {
    getTicketMock.mockResolvedValue(
      makeTicket({ status: 'Resolved', resolution_notes: 'Cleared the jam and replaced the roller.' }),
    )
    renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByRole('heading', { name: 'Resolution' })).toBeInTheDocument()
    expect(screen.getByText('Cleared the jam and replaced the roller.')).toBeInTheDocument()
  })
})

describe('AdminTicketDetailPage: activity', () => {
  it('shows a message when there is no activity', async () => {
    renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByText('No activity recorded.')).toBeInTheDocument()
  })

  it('describes each kind of history entry', async () => {
    getTicketMock.mockResolvedValue(
      makeTicket({
        history: [
          history({ action: 'created' }),
          history({ action: 'assigned', field_name: 'assigned_to', new_value: 'Admin Two' }),
          history({
            action: 'reassigned',
            field_name: 'assigned_to',
            old_value: 'Admin Two',
            new_value: 'Admin One',
          }),
          history({ action: 'unassigned', field_name: 'assigned_to', old_value: 'Admin One' }),
          history({ action: 'unassigned', field_name: 'assigned_to', old_value: null }),
          history({ action: 'assigned', field_name: 'assigned_to', new_value: null }),
          history({ action: 'reassigned', field_name: 'assigned_to' }),
          history({ field_name: 'resolution_notes', new_value: 'Replaced the roller' }),
          history({ field_name: 'status', old_value: 'Open', new_value: 'In Progress' }),
          history({ field_name: 'priority', new_value: 'Critical' }),
          history({ field_name: 'status' }),
          history({ field_name: null }),
        ],
      }),
    )
    renderPage()
    await screen.findByRole('heading', { level: 1 })

    expect(screen.getByText('Ticket created')).toBeInTheDocument()
    expect(screen.getByText('Assigned to Admin Two')).toBeInTheDocument()
    expect(screen.getByText('Reassigned from Admin Two to Admin One')).toBeInTheDocument()
    expect(screen.getByText('Unassigned (was Admin One)')).toBeInTheDocument()
    expect(screen.getByText('Unassigned (was nobody)')).toBeInTheDocument()
    expect(screen.getByText('Assigned to nobody')).toBeInTheDocument()
    expect(screen.getByText('Reassigned from nobody to nobody')).toBeInTheDocument()
    expect(screen.getByText('Resolution recorded: Replaced the roller')).toBeInTheDocument()
    expect(screen.getByText('Status changed from Open to In Progress')).toBeInTheDocument()
    expect(screen.getByText('Priority set to Critical')).toBeInTheDocument()
    expect(screen.getByText('Status updated')).toBeInTheDocument()
    expect(screen.getByText('Ticket updated')).toBeInTheDocument()
    expect(screen.queryByText('No activity recorded.')).not.toBeInTheDocument()
  })

  it('shows who did it and when, falling back to the actor type', async () => {
    getTicketMock.mockResolvedValue(
      makeTicket({
        history: [
          history({ action: 'created', actor_name: 'Asha Rao', actor_type: 'Employee' }),
          history({
            field_name: 'priority',
            new_value: 'Low',
            actor_name: null,
            actor_type: 'System',
            created_at: '2026-12-04T07:15:00Z',
          }),
        ],
      }),
    )
    renderPage()
    await screen.findByRole('heading', { level: 1 })

    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('Asha Rao')
    expect(items[0]).toHaveTextContent(formatDateTime('2026-12-03T08:00:00Z'))
    expect(items[1]).toHaveTextContent('System')
    expect(items[1]).toHaveTextContent(formatDateTime('2026-12-04T07:15:00Z'))
  })
})

describe('AdminTicketDetailPage: child sections', () => {
  it('gives the controls the ticket and only the admins from the lookups', async () => {
    renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByTestId('controls-ticket')).toHaveTextContent('T-1001')
    expect(screen.getByTestId('controls-admins')).toHaveTextContent('Admin One|Admin Two')
  })

  it('gives the comments and attachments the ticket number', async () => {
    renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByTestId('comments')).toHaveTextContent('T-1001')
    expect(screen.getByTestId('attachments')).toHaveTextContent('T-1001')
  })

  it('shows the updated ticket when the controls report a change', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('heading', { level: 1 })

    await user.click(screen.getByRole('button', { name: 'Simulate update' }))

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Updated subject')
    expect(screen.getByRole('heading', { name: 'Resolution' })).toBeInTheDocument()
    expect(screen.getByText('Replaced the roller')).toBeInTheDocument()
    expect(screen.getByText('Resolved', { selector: 'dt' })).toBeInTheDocument()
  })
})

describe('AdminTicketDetailPage: back link', () => {
  it('goes back to the plain list by default', async () => {
    renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByRole('link', { name: 'Back to tickets' })).toHaveAttribute(
      'href',
      '/admin/tickets',
    )
  })

  it('goes back to the list with the same filters when the list passed them', async () => {
    renderPage({
      pathname: '/admin/tickets/T-1001',
      state: { listQuery: 'status=Open&page=2' },
    })
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByRole('link', { name: 'Back to tickets' })).toHaveAttribute(
      'href',
      '/admin/tickets?status=Open&page=2',
    )
  })

  it('ignores an empty list query', async () => {
    renderPage({ pathname: '/admin/tickets/T-1001', state: { listQuery: '' } })
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByRole('link', { name: 'Back to tickets' })).toHaveAttribute(
      'href',
      '/admin/tickets',
    )
  })

  it('opens the list with the filters restored when clicked', async () => {
    const user = userEvent.setup()
    renderPage({
      pathname: '/admin/tickets/T-1001',
      state: { listQuery: 'priority=High' },
    })
    await screen.findByRole('heading', { level: 1 })

    await user.click(screen.getByRole('link', { name: 'Back to tickets' }))

    expect(await screen.findByText('Ticket list page')).toBeInTheDocument()
    expect(screen.getByTestId('list-search')).toHaveTextContent('?priority=High')
  })
})

describe('AdminTicketDetailPage: errors', () => {
  it('says the ticket was not found on a 404', async () => {
    getTicketMock.mockRejectedValue(new ApiError(404, 'Not found'))
    renderPage('/admin/tickets/T-9999')
    expect(await screen.findByRole('alert')).toHaveTextContent('Ticket not found.')
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument()
  })

  it('shows a generic error for other API errors', async () => {
    getTicketMock.mockRejectedValue(new ApiError(500, 'Request failed'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to load this ticket. Please try again.',
    )
  })

  it('shows a generic error for a network failure', async () => {
    getTicketMock.mockRejectedValue(new TypeError('Failed to fetch'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to load this ticket. Please try again.',
    )
  })

  it('shows a generic error when only the lookups fail', async () => {
    getLookupsMock.mockRejectedValue(new ApiError(500, 'Request failed'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to load this ticket. Please try again.',
    )
  })

  it('keeps the back link (with filters) on the error screen', async () => {
    getTicketMock.mockRejectedValue(new ApiError(404, 'Not found'))
    renderPage({
      pathname: '/admin/tickets/T-9999',
      state: { listQuery: 'status=Closed' },
    })
    await screen.findByRole('alert')
    expect(screen.getByRole('link', { name: 'Back to tickets' })).toHaveAttribute(
      'href',
      '/admin/tickets?status=Closed',
    )
  })

  it('calls sessionExpired on a 401 from the ticket', async () => {
    getTicketMock.mockRejectedValue(new ApiError(401, 'Not authenticated'))
    renderPage()
    await waitFor(() => expect(sessionExpired).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('Unable to load this ticket. Please try again.')).not.toBeInTheDocument()
  })

  it('calls sessionExpired on a 401 from the lookups', async () => {
    getLookupsMock.mockRejectedValue(new ApiError(401, 'Not authenticated'))
    renderPage()
    await waitFor(() => expect(sessionExpired).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('Unable to load this ticket. Please try again.')).not.toBeInTheDocument()
  })

  it('does not call sessionExpired for other errors', async () => {
    getTicketMock.mockRejectedValue(new ApiError(403, 'Forbidden'))
    renderPage()
    await screen.findByRole('alert')
    expect(sessionExpired).not.toHaveBeenCalled()
  })
})

describe('AdminTicketDetailPage: changing ticket', () => {
  it('loads the other ticket when the address changes and resets the page', async () => {
    const user = userEvent.setup()
    const pending = deferred<AdminTicketDetail>()
    renderPage()
    await screen.findByRole('heading', { level: 1 })

    getTicketMock.mockReturnValue(pending.promise)
    await user.click(screen.getByRole('link', { name: 'Go to T-2002' }))

    expect(getTicketMock).toHaveBeenLastCalledWith('T-2002')
    expect(screen.getByRole('status')).toHaveTextContent('Loading ticket...')
    expect(screen.queryByText('Printer is jammed')).not.toBeInTheDocument()

    pending.resolve(makeTicket({ ticket_number: 'T-2002', subject: 'VPN keeps disconnecting' }))
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
      'VPN keeps disconnecting',
    )
    expect(screen.getByTestId('comments')).toHaveTextContent('T-2002')
  })

  it('ignores a slow response for the ticket that was left', async () => {
    const user = userEvent.setup()
    const slow = deferred<AdminTicketDetail>()
    getTicketMock.mockImplementation((number) =>
      number === 'T-1001'
        ? slow.promise
        : Promise.resolve(makeTicket({ ticket_number: 'T-2002', subject: 'Newest ticket' })),
    )
    renderPage()

    await user.click(screen.getByRole('link', { name: 'Go to T-2002' }))
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Newest ticket')

    slow.resolve(makeTicket({ subject: 'Old ticket' }))
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Newest ticket')
    expect(screen.queryByText('Old ticket')).not.toBeInTheDocument()
  })

  it('does not call sessionExpired for a 401 that arrives after leaving the ticket', async () => {
    const user = userEvent.setup()
    const slow = deferred<AdminTicketDetail>()
    getTicketMock.mockImplementation((number) =>
      number === 'T-1001'
        ? slow.promise
        : Promise.resolve(makeTicket({ ticket_number: 'T-2002', subject: 'Newest ticket' })),
    )
    renderPage()

    await user.click(screen.getByRole('link', { name: 'Go to T-2002' }))
    await screen.findByRole('heading', { level: 1 })

    slow.reject(new ApiError(401, 'Not authenticated'))
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(sessionExpired).not.toHaveBeenCalled()
  })
})
