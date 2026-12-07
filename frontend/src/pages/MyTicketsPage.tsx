import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../api/client'
import { getMyTickets } from '../api/employeePortal'
import { useEmployee } from '../employeeContext'
import type { TicketSummary } from '../types/ticket'
import './MyTicketsPage.css'
import { formatDateTime } from '../format'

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
    <div className="my-tickets">
      <h1>My tickets</h1>
      <p>
        {employee.full_name} ({employee.employee_id})
      </p>
      <p className="my-tickets__actions">
        <Link to="/portal/new">Raise a new ticket</Link>
        <Link to="/portal">Back to portal</Link>
      </p>
      {content}
    </div>
  )
}
