import { screen } from '@testing-library/react'
import { Route } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EmployeeContext } from '../employeeContext'
import { formatDateTime } from '../format'
import { jsonResponse, mockFetch } from '../test/http'
import { renderRoutes } from '../test/render'
import TicketDetailPage from './TicketDetailPage'

// Attachments and comments make their own API calls; they are tested separately
vi.mock('../components/TicketAttachments', () => ({
  default: ({ canDelete }: { canDelete: boolean }) => (
    <p>Attachments stub (delete {canDelete ? 'on' : 'off'})</p>
  ),
}))
vi.mock('../components/TicketComments', () => ({
  default: () => <p>Comments stub</p>,
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const EMPLOYEE = { employee_id: 'WTL-999', full_name: 'Asha Rao', last_login_at: null }

const TICKET = {
  ticket_number: 'TKT-2026-000001',
  subject: 'Printer is jammed',
  description: 'Paper gets stuck\nin tray 2',
  category_name: 'Hardware',
  requested_priority: 'High',
  priority: 'Critical',
  status: 'In Progress',
  resolution_notes: null,
  due_at: null,
  created_at: '2026-03-10T09:30:00Z',
  updated_at: '2026-03-11T09:30:00Z',
  resolved_at: null,
  closed_at: null,
  employee_id: 'WTL-999',
  employee_name: 'Asha Rao',
  history: [],
}

function renderPage(ticketNumber = TICKET.ticket_number, sessionExpired = vi.fn()) {
  renderRoutes(
    <Route
      path="/portal/tickets/:ticketNumber"
      element={
        <EmployeeContext.Provider value={{ employee: EMPLOYEE, sessionExpired }}>
          <TicketDetailPage />
        </EmployeeContext.Provider>
      }
    />,
    { route: `/portal/tickets/${ticketNumber}` },
  )
  return { sessionExpired }
}

describe('TicketDetailPage: loading and errors', () => {
  it('shows a loading state, then the ticket', async () => {
    mockFetch(jsonResponse(TICKET))
    renderPage()
    expect(screen.getByText('Loading ticket...')).toBeInTheDocument()
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Printer is jammed' }),
    ).toBeInTheDocument()
  })

  it('requests the ticket named in the address', async () => {
    const fetchMock = mockFetch(jsonResponse(TICKET))
    renderPage('TKT-2026-000001')
    await screen.findByRole('heading', { level: 1 })
    expect(fetchMock.mock.calls[0][0]).toBe('/api/employee/tickets/TKT-2026-000001')
  })

  it('says "Ticket not found." for a 404', async () => {
    mockFetch(jsonResponse({ detail: 'Ticket not found' }, 404))
    renderPage('TKT-2026-999999')
    expect(await screen.findByText('Ticket not found.')).toBeInTheDocument()
  })

  it('shows a generic message for other server errors', async () => {
    mockFetch(jsonResponse({ detail: 'Server down' }, 500))
    renderPage()
    expect(
      await screen.findByText('Unable to load this ticket. Please try again.'),
    ).toBeInTheDocument()
  })

  it('ends the session when the server says 401', async () => {
    mockFetch(jsonResponse({ detail: 'Not authenticated' }, 401))
    const { sessionExpired } = renderPage()
    await vi.waitFor(() => expect(sessionExpired).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('Unable to load this ticket. Please try again.')).not.toBeInTheDocument()
  })

  it('has a link back to the ticket list', async () => {
    mockFetch(jsonResponse({ detail: 'Ticket not found' }, 404))
    renderPage()
    await screen.findByText('Ticket not found.')
    expect(screen.getByRole('link', { name: 'Back to my tickets' })).toHaveAttribute(
      'href',
      '/portal/tickets',
    )
  })
})

describe('TicketDetailPage: the ticket', () => {
  it('shows the number, subject, status and priority', async () => {
    mockFetch(jsonResponse(TICKET))
    renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByText('TKT-2026-000001')).toBeInTheDocument()
    expect(screen.getByText('In Progress')).toBeInTheDocument()
    expect(screen.getByText('Critical')).toBeInTheDocument()
  })

  it('keeps line breaks in the description', async () => {
    mockFetch(jsonResponse(TICKET))
    renderPage()
    const text = await screen.findByText((_, el) =>
      el?.tagName === 'P' && el.textContent === 'Paper gets stuck\nin tray 2',
    )
    expect(text).toHaveClass('whitespace-pre-wrap')
  })

  it('shows the employee\'s suggested priority only when it differs from the current one', async () => {
    mockFetch(jsonResponse(TICKET))
    renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByText('You suggested')).toBeInTheDocument()
    expect(screen.getByText('High')).toBeInTheDocument()
  })

  it('hides the suggested priority when the admin kept the same one', async () => {
    mockFetch(jsonResponse({ ...TICKET, priority: 'High', requested_priority: 'High' }))
    renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByText('You suggested')).not.toBeInTheDocument()
  })

  it('shows the resolution notes when present', async () => {
    mockFetch(
      jsonResponse({
        ...TICKET,
        status: 'Resolved',
        resolution_notes: 'Replaced the tray roller',
        resolved_at: '2026-03-11T15:00:00Z',
      }),
    )
    renderPage()
    expect(await screen.findByText('Resolution')).toBeInTheDocument()
    expect(screen.getByText('Replaced the tray roller')).toBeInTheDocument()
  })

  it('hides the resolution section when there are no notes', async () => {
    mockFetch(jsonResponse(TICKET))
    renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByText('Resolution')).not.toBeInTheDocument()
  })

  it('shows dates only when they are set', async () => {
    mockFetch(
      jsonResponse({ ...TICKET, resolved_at: '2026-03-11T15:00:00Z' }),
    )
    renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByText('Raised')).toBeInTheDocument()
    expect(screen.getByText('Resolved')).toBeInTheDocument()
    expect(screen.queryByText('Closed')).not.toBeInTheDocument()
    expect(screen.queryByText('Due')).not.toBeInTheDocument()
    expect(screen.getByText(formatDateTime(TICKET.created_at))).toBeInTheDocument()
  })
})

describe('TicketDetailPage: activity', () => {
  it('describes a status change using the old and new values', async () => {
    mockFetch(
      jsonResponse({
        ...TICKET,
        history: [
          {
            action: 'updated',
            field_name: 'status',
            old_value: 'Open',
            new_value: 'In Progress',
            actor_type: 'Admin',
            created_at: '2026-03-10T10:00:00Z',
          },
        ],
      }),
    )
    renderPage()
    expect(
      await screen.findByText('Status changed from Open to In Progress'),
    ).toBeInTheDocument()
    expect(screen.getByText(/IT support/)).toBeInTheDocument()
  })

  it('describes creation, a value set, and an update with no value', async () => {
    mockFetch(
      jsonResponse({
        ...TICKET,
        history: [
          { action: 'created', field_name: null, old_value: null, new_value: null,
            actor_type: 'Employee', created_at: '2026-03-10T09:30:00Z' },
          { action: 'updated', field_name: 'priority', old_value: null, new_value: 'High',
            actor_type: 'Admin', created_at: '2026-03-10T10:00:00Z' },
          { action: 'updated', field_name: 'assignment', old_value: null, new_value: null,
            actor_type: 'System', created_at: '2026-03-10T10:05:00Z' },
        ],
      }),
    )
    renderPage()
    expect(await screen.findByText('Ticket created')).toBeInTheDocument()
    expect(screen.getByText('Priority set to High')).toBeInTheDocument()
    expect(screen.getByText('Assignment updated')).toBeInTheDocument()
    expect(screen.getByText(/^You ·/)).toBeInTheDocument()
    expect(screen.getByText(/^System/)).toBeInTheDocument()
  })

  it('says so when there is no history', async () => {
    mockFetch(jsonResponse(TICKET))
    renderPage()
    expect(await screen.findByText('No activity recorded.')).toBeInTheDocument()
  })
})

describe('TicketDetailPage: attachments and comments', () => {
  it('passes the ticket number to attachments and allows deletion while open', async () => {
    mockFetch(jsonResponse(TICKET))
    renderPage()
    expect(await screen.findByText('Attachments stub (delete on)')).toBeInTheDocument()
  })

  it('does not allow attachment deletion on a Closed ticket', async () => {
    mockFetch(jsonResponse({ ...TICKET, status: 'Closed', closed_at: '2026-03-12T00:00:00Z' }))
    renderPage()
    expect(await screen.findByText('Attachments stub (delete off)')).toBeInTheDocument()
  })

  it('shows the comments section', async () => {
    mockFetch(jsonResponse(TICKET))
    renderPage()
    expect(await screen.findByText('Comments stub')).toBeInTheDocument()
  })
})

