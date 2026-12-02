import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { getMyTickets } from '../api/employeePortal'
import { getEmployeeIdentity } from '../employeeIdentity'
import type { TicketSummary } from '../types/ticket'
import './MyTicketsPage.css'
import { formatDateTime } from '../format'


export default function MyTicketsPage() {
  const identity = getEmployeeIdentity()
  const employeeId = identity?.employee_id

  const [tickets, setTickets] = useState<TicketSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!employeeId) return

    let cancelled = false

    getMyTickets(employeeId)
      .then((data) => {
        if (!cancelled) setTickets(data)
      })
      .catch(() => {
        if (!cancelled) {
          setError('Unable to load your tickets. Please try again.')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [employeeId])

  if (!identity) {
    return <Navigate to="/" replace />
  }

  let content
  if (loading) {
    content = <p>Loading your tickets...</p>
  } else if (error) {
    content = (
      <p className="my-tickets__error" role="alert">
        {error}
      </p>
    )
  } else if (tickets.length === 0) {
    content = (
      <p>
        You have not raised any tickets yet.{' '}
        <Link to="/portal/new">Raise your first ticket</Link>
      </p>
    )
  } else {
    content = (
      <div className="my-tickets__table-wrap">
        <table className="my-tickets__table">
          <thead>
            <tr>
              <th>Ticket</th>
              <th>Subject</th>
              <th>Category</th>
              <th>Status</th>
              <th>Priority</th>
              <th>Raised</th>
            </tr>
          </thead>
          <tbody>
            {tickets.map((t) => (
              <tr key={t.ticket_number}>
                <td>
                  <Link to={`/portal/tickets/${t.ticket_number}`}>
                    {t.ticket_number}
                  </Link>
                </td>
                <td>{t.subject}</td>
                <td>{t.category_name}</td>
                <td>{t.status}</td>
                <td>{t.priority}</td>
                <td>{formatDateTime(t.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  return (
    <main className="my-tickets">
      <h1>My tickets</h1>
      <p>
        {identity.full_name} ({identity.employee_id})
      </p>
      <p className="my-tickets__actions">
        <Link to="/portal/new">Raise a new ticket</Link>
        <Link to="/portal">Back to portal</Link>
      </p>
      {content}
    </main>
  )
}
