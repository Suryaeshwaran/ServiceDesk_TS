import { CircleCheck } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../api/client'
import { getCategories, submitTicket } from '../api/employeePortal'
import { useEmployee } from '../employeeContext'
import {
  PRIORITIES,
  type Category,
  type Priority,
  type TicketCreated,
} from '../types/ticket'
import ErrorState from '@/components/ErrorState'
import LoadingState from '@/components/LoadingState'
import PageHeader from '@/components/PageHeader'
import PriorityBadge from '@/components/PriorityBadge'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

export default function NewTicketPage() {
  const { employee, sessionExpired } = useEmployee()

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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    setError(null)
    setSubmitting(true)

    try {
      const ticket = await submitTicket({
        category_id: Number(categoryId),
        subject: subject.trim(),
        description: description.trim(),
        requested_priority: priority,
      })
      setCreated(ticket)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        sessionExpired()
        return
      }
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
      <Card className="mx-auto w-full max-w-xl">
        <CardContent className="flex flex-col items-center gap-4 text-center">
          <CircleCheck aria-hidden="true" className="size-12 text-success" />
          <h1 className="text-2xl font-semibold">Ticket submitted</h1>
          <p>
            Your ticket number is{' '}
            <strong className="whitespace-nowrap">{created.ticket_number}</strong>. Please keep it
            for reference.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm">
            <span className="flex items-center gap-2">
              Status: <StatusBadge status={created.status} />
            </span>
            <span className="flex items-center gap-2">
              Priority: <PriorityBadge priority={created.priority} />
            </span>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button type="button" onClick={resetForm}>
              Submit another ticket
            </Button>
            <Button variant="outline" asChild>
              <Link to="/portal/tickets">View my tickets</Link>
            </Button>
            <Button variant="ghost" asChild>
              <Link to="/portal">Back to portal</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  let categoryField
  if (categoriesLoading) {
    categoryField = <LoadingState label="Loading categories..." rows={1} />
  } else if (categoriesError) {
    categoryField = <ErrorState message={categoriesError} />
  } else if (categories.length === 0) {
    categoryField = (
      <p className="text-sm text-muted-foreground">No categories are available. Please contact IT.</p>
    )
  } else {
    categoryField = (
      <Select value={categoryId} onValueChange={setCategoryId} required disabled={submitting}>
        <SelectTrigger id="ticket-category" className="w-full">
          <SelectValue placeholder="Select a category" />
        </SelectTrigger>
        <SelectContent>
          {categories.map((c) => (
            <SelectItem key={c.id} value={String(c.id)}>
              {c.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }

  return (
    <div className="mx-auto w-full max-w-xl text-left">
      <PageHeader
        title="Raise a ticket"
        description={`Submitting as ${employee.full_name} (${employee.employee_id})`}
      />
      <Card>
        <CardContent>
          <form className="space-y-4" onSubmit={handleSubmit}>
            <div className="space-y-2">
              <Label htmlFor="ticket-category">Category</Label>
              {categoryField}
            </div>

            <div className="space-y-2">
              <Label htmlFor="ticket-subject">Subject</Label>
              <Input
                id="ticket-subject"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                required
                maxLength={200}
                disabled={submitting}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="ticket-description">Description</Label>
              <Textarea
                id="ticket-description"
                className="min-h-36"
                rows={6}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
                maxLength={5000}
                disabled={submitting}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="ticket-priority">Suggested priority</Label>
              <Select
                value={priority}
                onValueChange={(value) => setPriority(value as Priority)}
                disabled={submitting}
              >
                <SelectTrigger id="ticket-priority" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRIORITIES.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {error && <ErrorState message={error} />}

            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" asChild>
                <Link to="/portal">Cancel</Link>
              </Button>
              <Button type="submit" disabled={submitting || categoryId === ''}>
                {submitting ? 'Submitting...' : 'Submit ticket'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
