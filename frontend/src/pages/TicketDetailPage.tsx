import { useEffect, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { getMyTicket } from '../api/employeePortal'
import TicketAttachments from '../components/TicketAttachments'
import TicketComments from '../components/TicketComments'
import { getEmployeeIdentity } from '../employeeIdentity'
import { formatDateTime } from '../format'
import type { TicketDetail, TicketHistoryEntry } from '../types/ticket'
import './TicketDetailPage.css'

const ACTOR_LABELS: Record<string, string> = {
  Employee: 'You',
  Admin: 'IT support',
  System: 'System',
}

function describeHistory(entry: TicketHistoryEntry): string {
  if (entry.action === 'created') return 'Ticket created'

  const field = entry.field_name
    ? entry.field_name.charAt(0).toUpperCase() + entry.field_name.slice(1)
    : 'Ticket'

  if (entry.old_value && entry.new_value) {
    return `${field} changed from ${entry.old_value} to ${entry.new_value}`
  }
  if (entry.new_value) return `${field} set to ${entry.new_value}`
  return `${field} updated`
}

export default function TicketDetailPage() {
  const { ticketNumber } = useParams<{ ticketNumber: string }>()
  const identity = getEmployeeIdentity()
  const employeeId = identity?.employee_id

  const [ticket, setTicket] = useState<TicketDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!employeeId || !ticketNumber) return

    let cancelled = false

    getMyTicket(employeeId, ticketNumber)
      .then((data) => {
        if (!cancelled) setTicket(data)
      })
      .catch((err) => {
        if (cancelled) return
        setError(
          err instanceof ApiError && err.status === 404
            ? 'Ticket not found.'
            : 'Unable to load this ticket. Please try again.',
        )
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [employeeId, ticketNumber])

  if (!identity) {
    return <Navigate to="/" replace />
  }

  let content
  if (loading) {
    content = <p>Loading ticket...</p>
  } else if (error || !ticket) {
    content = (
      <p className="ticket-detail__error" role="alert">
        {error ?? 'Ticket not found.'}
      </p>
    )
  } else {
    content = (
      <>
        <h1>{ticket.subject}</h1>
        <p className="ticket-detail__number">{ticket.ticket_number}</p>

        <dl className="ticket-detail__summary">
          <dt>Status</dt>
          <dd>{ticket.status}</dd>
          <dt>Priority</dt>
          <dd>
            {ticket.priority}
            {ticket.priority !== ticket.requested_priority &&
              ` (you suggested ${ticket.requested_priority})`}
          </dd>
          <dt>Category</dt>
          <dd>{ticket.category_name}</dd>
          <dt>Raised</dt>
          <dd>{formatDateTime(ticket.created_at)}</dd>
          <dt>Last updated</dt>
          <dd>{formatDateTime(ticket.updated_at)}</dd>
          {ticket.due_at && (
            <>
              <dt>Due</dt>
              <dd>{formatDateTime(ticket.due_at)}</dd>
            </>
          )}
          {ticket.resolved_at && (
            <>
              <dt>Resolved</dt>
              <dd>{formatDateTime(ticket.resolved_at)}</dd>
            </>
          )}
          {ticket.closed_at && (
            <>
              <dt>Closed</dt>
              <dd>{formatDateTime(ticket.closed_at)}</dd>
            </>
          )}
        </dl>

        <h2>Description</h2>
        <p className="ticket-detail__text">{ticket.description}</p>

        {ticket.resolution_notes && (
          <>
            <h2>Resolution</h2>
            <p className="ticket-detail__text">{ticket.resolution_notes}</p>
          </>
        )}

        <h2>Activity</h2>
        {ticket.history.length === 0 ? (
          <p>No activity recorded.</p>
        ) : (
          <ul className="ticket-detail__history">
            {ticket.history.map((h, index) => (
              <li key={index}>
                {describeHistory(h)}
                <span className="ticket-detail__meta">
                  {' '}
                  &middot; {ACTOR_LABELS[h.actor_type] ?? h.actor_type} &middot;{' '}
                  {formatDateTime(h.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}

        <TicketAttachments
          employeeId={identity.employee_id}
          ticketNumber={ticket.ticket_number}
          canDelete={ticket.status !== 'Closed'}
        />

        <TicketComments
          employeeId={identity.employee_id}
          ticketNumber={ticket.ticket_number}
        />
      </>
    )
  }

  return (
    <main className="ticket-detail">
      <p>
        <Link to="/portal/tickets">&larr; Back to my tickets</Link>
      </p>
      {content}
    </main>
  )
}