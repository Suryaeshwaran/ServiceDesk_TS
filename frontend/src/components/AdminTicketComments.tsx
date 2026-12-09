import { useEffect, useState, type FormEvent } from 'react'
import { useAdmin } from '../adminContext'
import { addTicketComment, getTicketComments } from '../api/adminPortal'
import { ApiError } from '../api/client'
import { formatDateTime } from '../format'
import type { AdminComment } from '../types/admin'
import ErrorState from '@/components/ErrorState'
import LoadingState from '@/components/LoadingState'
import SectionCard from '@/components/SectionCard'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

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
    list = <LoadingState label="Loading comments..." rows={2} />
  } else if (loadError) {
    list = <ErrorState message={loadError} />
  } else if (comments.length === 0) {
    list = <p className="text-sm text-muted-foreground">No comments yet.</p>
  } else {
    list = (
      <ul className="space-y-3">
        {comments.map((c) => (
          <li
            key={c.id}
            className={c.author_type === 'Admin' ? 'rounded-lg border bg-muted p-3' : 'rounded-lg border p-3'}
          >
            <p className="text-sm text-muted-foreground">
              <strong className="text-foreground">{c.author_name ?? c.author_type}</strong>{' '}
              &middot; {c.author_type === 'Admin' ? 'IT support' : 'Employee'} &middot;{' '}
              {formatDateTime(c.created_at)}
            </p>
            <p className="mt-1 break-words whitespace-pre-wrap">{c.comment}</p>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <SectionCard title="Comments">
      {list}

      <form className="space-y-2" onSubmit={handleSubmit}>
        <Label htmlFor="admin-new-comment">
          Reply (the employee will see this as &quot;IT support&quot;)
        </Label>
        <Textarea
          id="admin-new-comment"
          rows={3}
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={submitting}
        />
        {postError && <ErrorState message={postError} />}
        <Button type="submit" disabled={submitting || text.trim() === ''}>
          {submitting ? 'Posting...' : 'Post comment'}
        </Button>
      </form>
    </SectionCard>
  )
}
