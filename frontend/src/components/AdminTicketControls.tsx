import { useState, type FormEvent } from 'react'
import { useAdmin } from '../adminContext'
import {
  assignTicket,
  changePriority,
  changeStatus,
  getTicket,
} from '../api/adminPortal'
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

  // null means "not touched": the field then shows the ticket's saved value
  const [assignee, setAssignee] = useState<string | null>(null)
  const [priority, setPriority] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [notes, setNotes] = useState('')

  const number = ticket.ticket_number
  const closed = ticket.status === 'Closed'

  const savedAssignee =
    ticket.assigned_admin_id === null ? '' : String(ticket.assigned_admin_id)
  const assigneeValue = assignee ?? savedAssignee
  const priorityValue = priority ?? ticket.priority
  const statusValue = status ?? ticket.status

  const assigneeChanged = assigneeValue !== savedAssignee
  const priorityChanged = priorityValue !== ticket.priority
  const statusChanged = statusValue !== ticket.status
  const dirty = assigneeChanged || priorityChanged || statusChanged

  const needsNotes = statusChanged && statusValue === 'Resolved'
  const canSubmit = dirty && !busy && (!needsNotes || notes.trim() !== '')

  // Active admins, plus the current assignee even if they are now inactive
  const assignable = admins.filter(
    (a) => a.is_active || a.id === ticket.assigned_admin_id,
  )

  // The current status first, then only the changes the backend allows
  const statusOptions = [ticket.status, ...ticket.allowed_next_statuses]

  function clearPending() {
    setAssignee(null)
    setPriority(null)
    setStatus(null)
    setNotes('')
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSubmit) return

    if (
      statusChanged &&
      statusValue === 'Closed' &&
      !window.confirm('Close this ticket? A closed ticket cannot be changed again.')
    ) {
      return
    }

    setError(null)
    setBusy(true)

    const saved: string[] = []
    let latest: AdminTicketDetail = ticket

    try {
      // Order matters: Closed tickets cannot have other fields changed,
      // so the status change goes last.
      if (assigneeChanged) {
        latest = await assignTicket(
          number,
          assigneeValue === '' ? null : Number(assigneeValue),
        )
        saved.push('Assignment')
      }
      if (priorityChanged) {
        latest = await changePriority(number, priorityValue as Priority)
        saved.push('Priority')
      }
      if (statusChanged) {
        latest = await changeStatus(
          number,
          statusValue,
          statusValue === 'Resolved' ? notes.trim() : undefined,
        )
        saved.push('Status')
      }

      onUpdated(latest)
      clearPending()
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        sessionExpired()
        return
      }

      const reason =
        err instanceof ApiError
          ? err.message
          : 'Unable to save the change. Please try again.'
      setError(
        saved.length > 0
          ? `${saved.join(' and ')} saved, but the rest was not: ${reason}`
          : reason,
      )

      // Show what is really saved now (another admin may have changed it)
      try {
        onUpdated(await getTicket(number))
        clearPending()
      } catch {
        // Could not reload (for example offline): keep the form as it is
      }
    } finally {
      setBusy(false)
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

      <form className="admin-ticket__status-form" onSubmit={handleSubmit}>
        <label className="admin-ticket__field">
          <span>Assigned to</span>
          <select
            value={assigneeValue}
            onChange={(e) => setAssignee(e.target.value)}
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
            value={priorityValue}
            onChange={(e) => setPriority(e.target.value)}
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

        <label className="admin-ticket__field">
          <span>Status</span>
          <select
            value={statusValue}
            onChange={(e) => setStatus(e.target.value)}
            disabled={busy || closed}
          >
            {statusOptions.map((s) => (
              <option key={s} value={s}>
                {s}
                {s === ticket.status ? ' (current)' : ''}
              </option>
            ))}
          </select>
        </label>

        {needsNotes && (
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

        {ticket.status === 'Resolved' && statusValue === 'In Progress' && (
          <p className="admin-ticket__hint">
            Reopening clears the resolution notes shown to the employee.
          </p>
        )}

        {!closed && (
          <div className="admin-ticket__actions">
            <button type="submit" disabled={!canSubmit}>
              {busy ? 'Saving...' : 'Update'}
            </button>
            <button
              type="button"
              onClick={() => {
                clearPending()
                setError(null)
              }}
              disabled={!dirty || busy}
            >
              Reset
            </button>
          </div>
        )}

        {error && (
          <p className="admin-ticket__error" role="alert">
            {error}
          </p>
        )}
      </form>
    </section>
  )
}