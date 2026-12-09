import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../api/client'
import { getMyTickets } from '../api/employeePortal'
import { useEmployee } from '../employeeContext'
import type { TicketSummary } from '../types/ticket'
import { formatDateTime } from '../format'
import EmptyState from '@/components/EmptyState'
import ErrorState from '@/components/ErrorState'
import LoadingState from '@/components/LoadingState'
import PageHeader from '@/components/PageHeader'
import PriorityBadge from '@/components/PriorityBadge'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

export default function MyTicketsPage() {
  const { employee, sessionExpired } = useEmployee()

  const [tickets, setTickets] = useState<TicketSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    getMyTickets()
      .then((data) => {
        if (!cancelled) setTickets(data)
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          sessionExpired()
          return
        }
        setError('Unable to load your tickets. Please try again.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [sessionExpired])

  let content
  if (loading) {
    content = <LoadingState label="Loading your tickets..." />
  } else if (error) {
    content = <ErrorState message={error} />
  } else if (tickets.length === 0) {
    content = (
      <EmptyState
        title="You have not raised any tickets yet."
        action={
          <Button asChild>
            <Link to="/portal/new">Raise your first ticket</Link>
          </Button>
        }
      />
    )
  } else {
    content = (
      <>
        {/* Cards on small screens, so nothing scrolls sideways */}
        <ul className="space-y-3 md:hidden">
          {tickets.map((t) => (
            <li key={t.ticket_number}>
              <Link
                to={`/portal/tickets/${t.ticket_number}`}
                className="block space-y-2 rounded-xl border bg-card p-4 hover:border-primary"
              >
                <span className="block text-sm font-medium text-primary">{t.ticket_number}</span>
                <span className="block font-medium break-words">{t.subject}</span>
                <span className="flex flex-wrap gap-2">
                  <StatusBadge status={t.status} />
                  <PriorityBadge priority={t.priority} />
                </span>
                <span className="block text-sm text-muted-foreground">
                  {t.category_name} &middot; {formatDateTime(t.created_at)}
                </span>
              </Link>
            </li>
          ))}
        </ul>

        <div className="hidden rounded-xl border bg-card md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Ticket</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Raised</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tickets.map((t) => (
                <TableRow key={t.ticket_number}>
                  <TableCell>
                    <Link
                      to={`/portal/tickets/${t.ticket_number}`}
                      className="font-medium whitespace-nowrap text-primary hover:underline"
                    >
                      {t.ticket_number}
                    </Link>
                  </TableCell>
                  <TableCell className="min-w-40 break-words whitespace-normal">
                    {t.subject}
                  </TableCell>
                  <TableCell className="whitespace-normal">{t.category_name}</TableCell>
                  <TableCell>
                    <StatusBadge status={t.status} />
                  </TableCell>
                  <TableCell>
                    <PriorityBadge priority={t.priority} />
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    {formatDateTime(t.created_at)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </>
    )
  }

  return (
    <div className="text-left">
      <PageHeader
        title="My tickets"
        description={`${employee.full_name} (${employee.employee_id})`}
        actions={
          <>
            <Button variant="ghost" asChild>
              <Link to="/portal">Back to portal</Link>
            </Button>
            <Button asChild>
              <Link to="/portal/new">Raise a new ticket</Link>
            </Button>
          </>
        }
      />
      {content}
    </div>
  )
}
