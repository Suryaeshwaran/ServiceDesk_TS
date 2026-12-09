import { ArrowLeft } from 'lucide-react'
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
import ErrorState from '@/components/ErrorState'
import LoadingState from '@/components/LoadingState'
import PriorityBadge from '@/components/PriorityBadge'
import SectionCard from '@/components/SectionCard'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'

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

  const backLink = (
    <Button variant="ghost" size="sm" className="mb-3 -ml-2" asChild>
      <Link to={backTo}>
        <ArrowLeft aria-hidden="true" />
        Back to tickets
      </Link>
    </Button>
  )

  if (loading) return <LoadingState label="Loading ticket..." rows={5} />

  if (error || !ticket) {
    return (
      <div>
        {backLink}
        <ErrorState message={error ?? 'Ticket not found.'} />
      </div>
    )
  }

  const details = [
    { label: 'Employee', value: `${ticket.employee_id} \u00b7 ${ticket.employee_name}` },
    { label: 'Category', value: ticket.category_name },
    { label: 'Assigned to', value: ticket.assigned_admin_name ?? 'Unassigned' },
    { label: 'Raised', value: formatDateTime(ticket.created_at) },
    { label: 'Last updated', value: formatDateTime(ticket.updated_at) },
    { label: 'Resolved', value: ticket.resolved_at && formatDateTime(ticket.resolved_at) },
    { label: 'Closed', value: ticket.closed_at && formatDateTime(ticket.closed_at) },
  ]

  return (
    <div className="mx-auto w-full max-w-6xl">
      {backLink}
      <header className="mb-4">
        <p className="text-sm text-muted-foreground">{ticket.ticket_number}</p>
        <h1 className="m-0 text-2xl font-semibold tracking-tight break-words">{ticket.subject}</h1>
        <div className="mt-2 flex flex-wrap gap-2">
          <StatusBadge status={ticket.status} />
          <PriorityBadge priority={ticket.priority} />
        </div>
      </header>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        {/* First on small screens, right-hand column on wide ones */}
        <div className="min-w-0 space-y-4 lg:order-last">
          <AdminTicketControls ticket={ticket} admins={admins} onUpdated={setTicket} />

          <SectionCard title="Details">
            <dl className="space-y-3 text-sm">
              {details.map(
                ({ label, value }) =>
                  value && (
                    <div key={label}>
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="font-medium break-words">{value}</dd>
                    </div>
                  ),
              )}
            </dl>
          </SectionCard>
        </div>

        <div className="min-w-0 space-y-4">
          <SectionCard title="Description">
            <p className="break-words whitespace-pre-wrap">{ticket.description}</p>
          </SectionCard>

          {ticket.resolution_notes && (
            <SectionCard title="Resolution">
              <p className="break-words whitespace-pre-wrap">{ticket.resolution_notes}</p>
            </SectionCard>
          )}

          <AdminTicketComments ticketNumber={ticket.ticket_number} />
          <AdminTicketAttachments ticketNumber={ticket.ticket_number} />

          <SectionCard title="Activity">
            {ticket.history.length === 0 ? (
              <p className="text-sm text-muted-foreground">No activity recorded.</p>
            ) : (
              <ul className="space-y-3 border-l pl-4 text-sm">
                {ticket.history.map((h, index) => (
                  <li key={index}>
                    <p className="break-words whitespace-pre-wrap">{describeHistory(h)}</p>
                    <p className="text-muted-foreground">
                      {h.actor_name ?? h.actor_type} &middot; {formatDateTime(h.created_at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      </div>
    </div>
  )
}

export default function AdminTicketDetailPage() {
  const { ticketNumber } = useParams<{ ticketNumber: string }>()
  if (!ticketNumber) return <p>Ticket not found.</p>

  // key resets all state when the ticket in the address changes
  return <TicketView key={ticketNumber} ticketNumber={ticketNumber} />
}
