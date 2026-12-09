import { ArrowLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { getMyTicket } from '../api/employeePortal'
import TicketAttachments from '../components/TicketAttachments'
import TicketComments from '../components/TicketComments'
import { useEmployee } from '../employeeContext'
import { formatDateTime } from '../format'
import type { TicketDetail, TicketHistoryEntry } from '../types/ticket'
import ErrorState from '@/components/ErrorState'
import LoadingState from '@/components/LoadingState'
import PriorityBadge from '@/components/PriorityBadge'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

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
  const { sessionExpired } = useEmployee()

  const [ticket, setTicket] = useState<TicketDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!ticketNumber) return

    let cancelled = false

    getMyTicket(ticketNumber)
      .then((data) => {
        if (!cancelled) setTicket(data)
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

  let content
  if (loading) {
    content = <LoadingState label="Loading ticket..." rows={5} />
  } else if (error || !ticket) {
    content = <ErrorState message={error ?? 'Ticket not found.'} />
  } else {
    const dates = [
      { label: 'Raised', value: ticket.created_at },
      { label: 'Last updated', value: ticket.updated_at },
      { label: 'Due', value: ticket.due_at },
      { label: 'Resolved', value: ticket.resolved_at },
      { label: 'Closed', value: ticket.closed_at },
    ]

    content = (
      <div className="space-y-4">
        <header>
          <p className="text-sm text-muted-foreground">{ticket.ticket_number}</p>
          <h1 className="text-2xl font-semibold tracking-tight break-words">{ticket.subject}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <StatusBadge status={ticket.status} />
            <PriorityBadge priority={ticket.priority} />
          </div>
        </header>

        <Card>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-muted-foreground">Category</dt>
                <dd className="font-medium break-words">{ticket.category_name}</dd>
              </div>
              {ticket.priority !== ticket.requested_priority && (
                <div>
                  <dt className="text-muted-foreground">You suggested</dt>
                  <dd className="font-medium">{ticket.requested_priority}</dd>
                </div>
              )}
              {dates.map(
                ({ label, value }) =>
                  value && (
                    <div key={label}>
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="font-medium">{formatDateTime(value)}</dd>
                    </div>
                  ),
              )}
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="font-semibold">Description</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="break-words whitespace-pre-wrap">{ticket.description}</p>
          </CardContent>
        </Card>

        {ticket.resolution_notes && (
          <Card className="border-success/50">
            <CardHeader>
              <CardTitle className="text-success">
                <h2 className="font-semibold">Resolution</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="break-words whitespace-pre-wrap">{ticket.resolution_notes}</p>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="font-semibold">Activity</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {ticket.history.length === 0 ? (
              <p className="text-sm text-muted-foreground">No activity recorded.</p>
            ) : (
              <ul className="space-y-3 border-l pl-4 text-sm">
                {ticket.history.map((h, index) => (
                  <li key={index}>
                    <p className="break-words">{describeHistory(h)}</p>
                    <p className="text-muted-foreground">
                      {ACTOR_LABELS[h.actor_type] ?? h.actor_type} &middot;{' '}
                      {formatDateTime(h.created_at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <TicketAttachments
          ticketNumber={ticket.ticket_number}
          canDelete={ticket.status !== 'Closed'}
        />

        <TicketComments ticketNumber={ticket.ticket_number} />
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-3xl text-left">
      <Button variant="ghost" size="sm" className="mb-3 -ml-2" asChild>
        <Link to="/portal/tickets">
          <ArrowLeft aria-hidden="true" />
          Back to my tickets
        </Link>
      </Button>
      {content}
    </div>
  )
}
