import { useState, type FormEvent } from 'react'
import { useAdmin } from '../adminContext'
import { assignTicket, changePriority, changeStatus } from '../api/adminPortal'
import { ApiError } from '../api/client'
import { PRIORITIES } from '../ticketOptions'
import type { AdminTicketDetail, LookupAdmin } from '../types/admin'
import type { Priority } from '../types/ticket'

interface Props {
  ticket: AdminTicketDetail
  admins: LookupAdmin[]
  onUpdated: (ticket: AdminTicketDetail) => void
}

export default function AdminTicketControls({ ticket, admins, onUpdated }: Props) {
  const { sessionExpired } = useAdmin()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nextStatus, setNextStatus] = useState('')
  const [notes, setNotes] = useState('')

  const number = ticket.ticket_number
  const closed = ticket.status === 'Closed'

  // Active admins, plus the current assignee even if they are now inactive
  const assignable = admins.filter(
    (a) => a.is_active || a.id === ticket.assigned_admin_id,
  )

  async function run(action: () => Promise<AdminTicketDetail>): Promise<boolean> {
    setError(null)
    setBusy(true)
    try {
      onUpdated(await action())
      return true
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        sessionExpired()
      } else {
        setError(
          err instanceof ApiError
            ? err.message
            : 'Unable to save the change. Please try again.',
        )
      }
      return false
    } finally {
      setBusy(false)
    }
  }

  function handleAssign(value: string) {
    void run(() => assignTicket(number, value === '' ? null : Number(value)))
  }

  function handlePriority(value: string) {
    void run(() => changePriority(number, value as Priority))
  }

  async function handleStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!nextStatus) return

    if (
      nextStatus === 'Closed' &&
      !window.confirm('Close this ticket? A closed ticket cannot be changed again.')
    ) {
      return
    }

    const ok = await run(() =>
      changeStatus(
        number,
        nextStatus,
        nextStatus === 'Resolved' ? notes.trim() : undefined,
      ),
    )
    if (ok) {
      setNextStatus('')
      setNotes('')
    }
  }

  return (
    <section className="admin-ticket__panel">
      <h2>Manage ticket</h2>

      {closed && (
        <p className="admin-ticket__hint">
          This ticket is closed and can no longer be changed. Comments and
          attachments are still available.
        </p>
      )}

      <label className="admin-ticket__field">
        <span>Assigned to</span>
        <select
          value={ticket.assigned_admin_id === null ? '' : String(ticket.assigned_admin_id)}
          onChange={(e) => handleAssign(e.target.value)}
          disabled={busy || closed}
        >
          <option value="">Unassigned</option>
          {assignable.map((a) => (
            <option key={a.id} value={String(a.id)}>
              {a.full_name} ({a.admin_id}){a.is_active ? '' : ' - inactive'}
            </option>
          ))}
        </select>
      </label>

      <label className="admin-ticket__field">
        <span>Priority</span>
        <select
          value={ticket.priority}
          onChange={(e) => handlePriority(e.target.value)}
          disabled={busy || closed}
        >
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        {ticket.priority !== ticket.requested_priority && (
          <span className="admin-ticket__hint">
            The employee suggested {ticket.requested_priority}.
          </span>
        )}
      </label>

      <div>
        Status: <strong>{ticket.status}</strong>
      </div>

      {ticket.allowed_next_statuses.length > 0 && (
        <form className="admin-ticket__status-form" onSubmit={handleStatus}>
          <label className="admin-ticket__field">
            <span>Change status to</span>
            <select
              value={nextStatus}
              onChange={(e) => setNextStatus(e.target.value)}
              disabled={busy}
            >
              <option value="">Select a status</option>
              {ticket.allowed_next_statuses.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>

          {nextStatus === 'Resolved' && (
            <label className="admin-ticket__field">
              <span>Resolution notes (required, shown to the employee)</span>
              <textarea
                rows={4}
                maxLength={5000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={busy}
              />
            </label>
          )}

          {ticket.status === 'Resolved' && nextStatus === 'In Progress' && (
            <p className="admin-ticket__hint">
              Reopening clears the resolution notes shown to the employee.
            </p>
          )}

          <button
            type="submit"
            disabled={
              busy || !nextStatus || (nextStatus === 'Resolved' && notes.trim() === '')
            }
          >
            {busy ? 'Saving...' : 'Update status'}
          </button>
        </form>
      )}

      {error && (
        <p className="admin-ticket__error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
