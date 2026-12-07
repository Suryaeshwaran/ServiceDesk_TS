import { useEffect, useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import { addTicketComment, getTicketComments } from '../api/employeePortal'
import { useEmployee } from '../employeeContext'
import { formatDateTime } from '../format'
import type { TicketComment } from '../types/ticket'
import './TicketComments.css'

const AUTHOR_LABELS: Record<string, string> = {
  Employee: 'You',
  Admin: 'IT support',
}

interface Props {
  ticketNumber: string
}

export default function TicketComments({ ticketNumber }: Props) {
  const { sessionExpired } = useEmployee()
  const [comments, setComments] = useState<TicketComment[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [text, setText] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [postError, setPostError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    getTicketComments(ticketNumber)
      .then((data) => {
        if (!cancelled) setComments(data)
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          sessionExpired()
          return
        }
        setLoadError('Unable to load comments. Please try again.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [ticketNumber, sessionExpired])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPostError(null)
    setSubmitting(true)

    try {
      const created = await addTicketComment(ticketNumber, text.trim())
      setComments((current) => [...current, created])
      setText('')
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        sessionExpired()
        return
      }
      setPostError(
        err instanceof ApiError
          ? err.message
          : 'Unable to post your comment. Please try again.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  let list
  if (loading) {
    list = <p>Loading comments...</p>
  } else if (loadError) {
    list = (
      <p className="ticket-comments__error" role="alert">
        {loadError}
      </p>
    )
  } else if (comments.length === 0) {
    list = <p>No comments yet.</p>
  } else {
    list = (
      <ul className="ticket-comments__list">
        {comments.map((c) => (
          <li key={c.id} className="ticket-comments__item">
            <div className="ticket-comments__meta">
              <strong>{AUTHOR_LABELS[c.author_type] ?? c.author_type}</strong>{' '}
              &middot; {formatDateTime(c.created_at)}
            </div>
            <p className="ticket-comments__text">{c.comment}</p>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <section className="ticket-comments">
      <h2>Comments</h2>
      {list}

      <form onSubmit={handleSubmit} className="ticket-comments__form">
        <label htmlFor="new-comment">Add a comment</label>
        <textarea
          id="new-comment"
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          required
          maxLength={2000}
          disabled={submitting}
        />
        {postError && (
          <p className="ticket-comments__error" role="alert">
            {postError}
          </p>
        )}
        <button type="submit" disabled={submitting || text.trim() === ''}>
          {submitting ? 'Posting...' : 'Post comment'}
        </button>
      </form>
    </section>
  )
}
