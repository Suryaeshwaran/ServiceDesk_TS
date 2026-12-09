import { useEffect, useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import { addTicketComment, getTicketComments } from '../api/employeePortal'
import { useEmployee } from '../employeeContext'
import { formatDateTime } from '../format'
import type { TicketComment } from '../types/ticket'
import ErrorState from '@/components/ErrorState'
import LoadingState from '@/components/LoadingState'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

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
              <strong className="text-foreground">
                {AUTHOR_LABELS[c.author_type] ?? c.author_type}
              </strong>{' '}
              &middot; {formatDateTime(c.created_at)}
            </p>
            <p className="mt-1 break-words whitespace-pre-wrap">{c.comment}</p>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="font-semibold">Comments</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {list}

        <form onSubmit={handleSubmit} className="space-y-2">
          <Label htmlFor="new-comment">Add a comment</Label>
          <Textarea
            id="new-comment"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            required
            maxLength={2000}
            disabled={submitting}
          />
          {postError && <ErrorState message={postError} />}
          <Button type="submit" disabled={submitting || text.trim() === ''}>
            {submitting ? 'Posting...' : 'Post comment'}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
