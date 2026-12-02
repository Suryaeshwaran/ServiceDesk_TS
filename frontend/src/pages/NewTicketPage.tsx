import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { ApiError } from '../api/client'
import { getCategories, submitTicket } from '../api/employeePortal'
import { getEmployeeIdentity } from '../employeeIdentity'
import {
  PRIORITIES,
  type Category,
  type Priority,
  type TicketCreated,
} from '../types/ticket'
import './NewTicketPage.css'

export default function NewTicketPage() {
  const identity = getEmployeeIdentity()

  const [categories, setCategories] = useState<Category[]>([])
  const [categoriesLoading, setCategoriesLoading] = useState(true)
  const [categoriesError, setCategoriesError] = useState<string | null>(null)

  const [categoryId, setCategoryId] = useState('')
  const [subject, setSubject] = useState('')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState<Priority>('Medium')

  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [created, setCreated] = useState<TicketCreated | null>(null)

  useEffect(() => {
    let cancelled = false

    getCategories()
      .then((data) => {
        if (!cancelled) setCategories(data)
      })
      .catch(() => {
        if (!cancelled) {
          setCategoriesError('Unable to load categories. Please refresh the page.')
        }
      })
      .finally(() => {
        if (!cancelled) setCategoriesLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [])

  if (!identity) {
    return <Navigate to="/" replace />
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!identity) return

    setError(null)
    setSubmitting(true)

    try {
      const ticket = await submitTicket({
        employee_id: identity.employee_id,
        full_name: identity.full_name,
        category_id: Number(categoryId),
        subject: subject.trim(),
        description: description.trim(),
        requested_priority: priority,
      })
      setCreated(ticket)
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to reach the server. Please try again.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  function resetForm() {
    setCategoryId('')
    setSubject('')
    setDescription('')
    setPriority('Medium')
    setError(null)
    setCreated(null)
  }

  if (created) {
    return (
      <main className="new-ticket">
        <div className="new-ticket__card">
          <h1>Ticket submitted</h1>
          <p>
            Your ticket number is <strong>{created.ticket_number}</strong>.
            Please keep it for reference.
          </p>
          <p>
            Status: {created.status} &middot; Priority: {created.priority}
          </p>
          <button type="button" onClick={resetForm}>
            Submit another ticket
          </button>
          <Link to="/portal/tickets">View my tickets</Link>
          <Link to="/portal">Back to portal</Link>
        </div>
      </main>
    )
  }

  let categoryField
  if (categoriesLoading) {
    categoryField = <p>Loading categories...</p>
  } else if (categoriesError) {
    categoryField = (
      <p className="new-ticket__error" role="alert">
        {categoriesError}
      </p>
    )
  } else if (categories.length === 0) {
    categoryField = <p>No categories are available. Please contact IT.</p>
  } else {
    categoryField = (
      <select
        id="ticket-category"
        value={categoryId}
        onChange={(e) => setCategoryId(e.target.value)}
        required
        disabled={submitting}
      >
        <option value="">Select a category</option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    )
  }

  return (
    <main className="new-ticket">
      <form className="new-ticket__card" onSubmit={handleSubmit}>
        <h1>Raise a ticket</h1>
        <p>
          Submitting as {identity.full_name} ({identity.employee_id})
        </p>

        <label htmlFor="ticket-category">Category</label>
        {categoryField}

        <label htmlFor="ticket-subject">Subject</label>
        <input
          id="ticket-subject"
          type="text"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          required
          maxLength={200}
          disabled={submitting}
        />

        <label htmlFor="ticket-description">Description</label>
        <textarea
          id="ticket-description"
          rows={6}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          required
          maxLength={5000}
          disabled={submitting}
        />

        <label htmlFor="ticket-priority">Suggested priority</label>
        <select
          id="ticket-priority"
          value={priority}
          onChange={(e) => setPriority(e.target.value as Priority)}
          disabled={submitting}
        >
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>

        {error && (
          <p className="new-ticket__error" role="alert">
            {error}
          </p>
        )}

        <button type="submit" disabled={submitting || categoryId === ''}>
          {submitting ? 'Submitting...' : 'Submit ticket'}
        </button>
        <Link to="/portal">Cancel</Link>
      </form>
    </main>
  )
}
