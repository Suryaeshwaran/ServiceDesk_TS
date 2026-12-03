import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useAdmin } from '../adminContext'
import { getLookups, getTicket } from '../api/adminPortal'
import { ApiError } from '../api/client'
import AdminTicketAttachments from '../components/AdminTicketAttachments'
import AdminTicketComments from '../components/AdminTicketComments'
import AdminTicketControls from '../components/AdminTicketControls'
import { formatDateTime } from '../format'
import type {
  AdminHistoryEntry,
  AdminTicketDetail,
  LookupAdmin,
} from '../types/admin'
import './AdminTicketDetailPage.css'

function capitalise(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function describeHistory(h: AdminHistoryEntry): string {
  if (h.action === 'created') return 'Ticket created'

  if (h.field_name === 'assigned_to') {
    if (h.action === 'unassigned') return `Unassigned (was ${h.old_value ?? 'nobody'})`
    if (h.action === 'reassigned') {
      return `Reassigned from ${h.old_value ?? 'nobody'} to ${h.new_value ?? 'nobody'}`
    }
    return `Assigned to ${h.new_value ?? 'nobody'}`
  }

  if (h.field_name === 'resolution_notes') {
    return `Resolution recorded: ${h.new_value ?? ''}`
  }

  const field = h.field_name ? capitalise(h.field_name) : 'Ticket'
  if (h.old_value && h.new_value) {
    return `${field} changed from ${h.old_value} to ${h.new_value}`
  }
  if (h.new_value) return `${field} set to ${h.new_value}`
  return `${field} updated`
}

function TicketView({ ticketNumber }: { ticketNumber: string }) {
  const { sessionExpired } = useAdmin()
  const location = useLocation()

  // The list passes its filters along so "Back" returns to the same view
  const listQuery = (location.state as { listQuery?: string } | null)?.listQuery
  const backTo = listQuery ? `/admin/tickets?${listQuery}` : '/admin/tickets'

  const [ticket, setTicket] = useState<AdminTicketDetail | null>(null)
  const [admins, setAdmins] = useState<LookupAdmin[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    Promise.all([getTicket(ticketNumber), getLookups()])
      .then(([detail, lookups]) => {
        if (cancelled) return
        setTicket(detail)
        setAdmins(lookups.admins)
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          sessionExpired()
          return
        }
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
  }, [ticketNumber, sessionExpired])

  if (loading) return <p>Loading ticket...</p>

  if (error || !ticket) {
    return (
      <div className="admin-ticket">
        <Link to={backTo} className="admin-ticket__back">
          &larr; Back to tickets
        </Link>
        <p className="admin-ticket__error" role="alert">
          {error ?? 'Ticket not found.'}
        </p>
      </div>
    )
  }

  return (
    <div className="admin-ticket">
      <Link to={backTo} className="admin-ticket__back">
        &larr; Back to tickets
      </Link>
      <h1>{ticket.subject}</h1>
      <p className="admin-ticket__meta-line">
        {ticket.ticket_number} &middot; {ticket.status} &middot; {ticket.priority}{' '}
        priority
      </p>

      <div className="admin-ticket__top">
        <AdminTicketControls ticket={ticket} admins={admins} onUpdated={setTicket} />

        <section className="admin-ticket__panel">
          <h2>Details</h2>
          <dl className="admin-ticket__summary">
            <dt>Employee</dt>
            <dd>
              {ticket.employee_id} &middot; {ticket.employee_name}
            </dd>
            <dt>Category</dt>
            <dd>{ticket.category_name}</dd>
            <dt>Assigned to</dt>
            <dd>{ticket.assigned_admin_name ?? 'Unassigned'}</dd>
            <dt>Raised</dt>
            <dd>{formatDateTime(ticket.created_at)}</dd>
            <dt>Last updated</dt>
            <dd>{formatDateTime(ticket.updated_at)}</dd>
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
        </section>
      </div>

      <section className="admin-ticket__section">
        <h2>Description</h2>
        <p className="admin-ticket__text">{ticket.description}</p>
      </section>

      {ticket.resolution_notes && (
        <section className="admin-ticket__section">
          <h2>Resolution</h2>
          <p className="admin-ticket__text">{ticket.resolution_notes}</p>
        </section>
      )}

      <AdminTicketComments ticketNumber={ticket.ticket_number} />
      <AdminTicketAttachments ticketNumber={ticket.ticket_number} />

      <section className="admin-ticket__section">
        <h2>Activity</h2>
        {ticket.history.length === 0 ? (
          <p>No activity recorded.</p>
        ) : (
          <ul className="admin-ticket__history">
            {ticket.history.map((h, index) => (
              <li key={index}>
                {describeHistory(h)}
                <span className="admin-ticket__muted">
                  {' '}
                  &middot; {h.actor_name ?? h.actor_type} &middot;{' '}
                  {formatDateTime(h.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

export default function AdminTicketDetailPage() {
  const { ticketNumber } = useParams<{ ticketNumber: string }>()
  if (!ticketNumber) return <p>Ticket not found.</p>

  // key resets all state when the ticket in the address changes
  return <TicketView key={ticketNumber} ticketNumber={ticketNumber} />
}
