import { useEffect, useState, type FormEvent } from 'react'
import { useAdmin } from '../adminContext'
import { addTicketComment, getTicketComments } from '../api/adminPortal'
import { ApiError } from '../api/client'
import { formatDateTime } from '../format'
import type { AdminComment } from '../types/admin'

export default function AdminTicketComments({
  ticketNumber,
}: {
  ticketNumber: string
}) {
  const { sessionExpired } = useAdmin()

  const [comments, setComments] = useState<AdminComment[]>([])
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
      } else {
        setPostError(
          err instanceof ApiError
            ? err.message
            : 'Unable to post the comment. Please try again.',
        )
      }
    } finally {
      setSubmitting(false)
    }
  }

  let list
  if (loading) {
    list = <p>Loading comments...</p>
  } else if (loadError) {
    list = (
      <p className="admin-ticket__error" role="alert">
        {loadError}
      </p>
    )
  } else if (comments.length === 0) {
    list = <p>No comments yet.</p>
  } else {
    list = (
      <ul className="admin-ticket__list">
        {comments.map((c) => (
          <li key={c.id} className="admin-ticket__item">
            <div className="admin-ticket__item-meta">
              <strong>{c.author_name ?? c.author_type}</strong> &middot;{' '}
              {c.author_type === 'Admin' ? 'IT support' : 'Employee'} &middot;{' '}
              {formatDateTime(c.created_at)}
            </div>
            <p className="admin-ticket__text">{c.comment}</p>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <section className="admin-ticket__section">
      <h2>Comments</h2>
      {list}

      <form className="admin-ticket__form" onSubmit={handleSubmit}>
        <label className="admin-ticket__field" htmlFor="admin-new-comment">
          <span>Reply (the employee will see this as &quot;IT support&quot;)</span>
        </label>
        <textarea
          id="admin-new-comment"
          className="admin-ticket__textarea"
          rows={3}
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={submitting}
        />
        {postError && (
          <p className="admin-ticket__error" role="alert">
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
