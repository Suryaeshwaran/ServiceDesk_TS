import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAdmin } from '../adminContext'
import { getLookups, getTickets } from '../api/adminPortal'
import { ApiError } from '../api/client'
import { formatDateTime } from '../format'
import { PRIORITIES, STATUSES } from '../ticketOptions'
import type { AdminLookups, AdminTicketPage } from '../types/admin'
import EmptyState from '@/components/EmptyState'
import ErrorState from '@/components/ErrorState'
import LoadingState from '@/components/LoadingState'
import NativeSelect from '@/components/NativeSelect'
import PageHeader from '@/components/PageHeader'
import PriorityBadge from '@/components/PriorityBadge'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'

interface Result {
  query: string
  page?: AdminTicketPage
  error?: string
}

export default function AdminTicketsPage() {
  const { sessionExpired } = useAdmin()
  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.toString()

  const [result, setResult] = useState<Result | null>(null)
  const [lookups, setLookups] = useState<AdminLookups | null>(null)

  const status = searchParams.get('status') ?? ''
  const priority = searchParams.get('priority') ?? ''
  const categoryId = searchParams.get('category_id') ?? ''
  const assignee = searchParams.get('assignee') ?? ''
  const q = searchParams.get('q') ?? ''
  const hasFilters = Boolean(status || priority || categoryId || assignee || q)

  useEffect(() => {
    let cancelled = false

    getLookups()
      .then((data) => {
        if (!cancelled) setLookups(data)
      })
      .catch((err) => {
        if (!cancelled && err instanceof ApiError && err.status === 401) {
          sessionExpired()
        }
      })

    return () => {
      cancelled = true
    }
  }, [sessionExpired])

  useEffect(() => {
    let cancelled = false

    getTickets(query)
      .then((page) => {
        if (!cancelled) setResult({ query, page })
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          sessionExpired()
          return
        }
        setResult({
          query,
          error:
            err instanceof ApiError && err.status === 422
              ? 'Some of the filters in the address are not valid.'
              : 'Unable to load tickets. Please try again.',
        })
      })

    return () => {
      cancelled = true
    }
  }, [query, sessionExpired])

  // The previous results stay on screen (dimmed) while new ones load
  const loading = result?.query !== query

  // Any filter change goes back to page 1 unless the page itself is changing
  function updateParams(changes: Record<string, string>) {
    const next = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    if (!('page' in changes)) next.delete('page')
    setSearchParams(next)
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = String(new FormData(event.currentTarget).get('q') ?? '').trim()
    updateParams({ q: value })
  }

  function renderPage(page: AdminTicketPage) {
    const totalPages = Math.max(1, Math.ceil(page.total / page.page_size))
    const from = page.total === 0 ? 0 : (page.page - 1) * page.page_size + 1
    const to = Math.min(page.page * page.page_size, page.total)

    if (page.items.length === 0) {
      return page.total === 0 ? (
        <EmptyState title="No tickets match these filters." />
      ) : (
        <EmptyState
          title="There are no tickets on this page."
          action={
            <Button type="button" variant="outline" onClick={() => updateParams({ page: '' })}>
              Go to the first page
            </Button>
          }
        />
      )
    }

    return (
      <>
        <p className="mb-2 text-sm text-muted-foreground">
          Showing {from}&ndash;{to} of {page.total} tickets
        </p>

        <div className={cn('transition-opacity', loading && 'opacity-50')}>
          {/* Cards below 1280px, so nothing scrolls sideways */}
          <ul className="grid gap-3 md:grid-cols-2 xl:hidden">
            {page.items.map((t) => (
              <li key={t.ticket_number} className="min-w-0">
                <Link
                  to={`/admin/tickets/${t.ticket_number}`}
                  state={{ listQuery: query }}
                  className="block h-full space-y-2 rounded-xl border bg-card p-4 hover:border-primary"
                >
                  <span className="block text-sm font-medium text-primary">{t.ticket_number}</span>
                  <span className="block font-medium break-words">{t.subject}</span>
                  <span className="flex flex-wrap gap-2">
                    <StatusBadge status={t.status} />
                    <PriorityBadge priority={t.priority} />
                  </span>
                  <span className="block text-sm break-words text-muted-foreground">
                    {t.employee_id} &middot; {t.employee_name}
                    <br />
                    {t.category_name} &middot; {t.assigned_admin_name ?? 'Unassigned'}
                    <br />
                    {formatDateTime(t.created_at)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          <div className="hidden rounded-xl border bg-card xl:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ticket</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Employee</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Priority</TableHead>
                  <TableHead>Assigned to</TableHead>
                  <TableHead>Raised</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.items.map((t) => (
                  <TableRow key={t.ticket_number}>
                    <TableCell>
                      <Link
                        to={`/admin/tickets/${t.ticket_number}`}
                        state={{ listQuery: query }}
                        className="font-medium whitespace-nowrap text-primary hover:underline"
                      >
                        {t.ticket_number}
                      </Link>
                    </TableCell>
                    <TableCell className="min-w-44 break-words whitespace-normal">
                      {t.subject}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <span className="block whitespace-nowrap">{t.employee_id}</span>
                      <span className="text-muted-foreground">{t.employee_name}</span>
                    </TableCell>
                    <TableCell className="whitespace-normal">{t.category_name}</TableCell>
                    <TableCell>
                      <StatusBadge status={t.status} />
                    </TableCell>
                    <TableCell>
                      <PriorityBadge priority={t.priority} />
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {t.assigned_admin_name ?? (
                        <span className="text-muted-foreground">Unassigned</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {formatDateTime(t.created_at)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-center gap-3 text-sm">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page.page <= 1}
            onClick={() =>
              updateParams({
                page: page.page - 1 > 1 ? String(page.page - 1) : '',
              })
            }
          >
            Previous
          </Button>
          <span>
            Page {page.page} of {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page.page >= totalPages}
            onClick={() => updateParams({ page: String(page.page + 1) })}
          >
            Next
          </Button>
        </div>
      </>
    )
  }

  let body
  if (!result) {
    body = <LoadingState label="Loading tickets..." rows={5} />
  } else if (!loading && result.error) {
    body = <ErrorState message={result.error} />
  } else if (result.page) {
    body = renderPage(result.page)
  } else {
    body = <LoadingState label="Loading tickets..." rows={5} />
  }

  return (
    <div>
      <PageHeader title="Tickets" />

      <div className="mb-4 grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1 text-sm font-medium">
          <span>Status</span>
          <NativeSelect
            value={status}
            onChange={(e) => updateParams({ status: e.target.value })}
          >
            <option value="">All statuses</option>
            <option value="Active">Active (not Resolved or Closed)</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </NativeSelect>
        </label>

        <label className="space-y-1 text-sm font-medium">
          <span>Priority</span>
          <NativeSelect
            value={priority}
            onChange={(e) => updateParams({ priority: e.target.value })}
          >
            <option value="">All priorities</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </NativeSelect>
        </label>

        <label className="space-y-1 text-sm font-medium">
          <span>Category</span>
          <NativeSelect
            value={categoryId}
            onChange={(e) => updateParams({ category_id: e.target.value })}
          >
            <option value="">All categories</option>
            {lookups?.categories.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
                {c.is_active ? '' : ' (inactive)'}
              </option>
            ))}
          </NativeSelect>
        </label>

        <label className="space-y-1 text-sm font-medium">
          <span>Assigned to</span>
          <NativeSelect
            value={assignee}
            onChange={(e) => updateParams({ assignee: e.target.value })}
          >
            <option value="">Anyone</option>
            <option value="me">Me</option>
            <option value="unassigned">Unassigned</option>
            {lookups?.admins.map((a) => (
              <option key={a.id} value={String(a.id)}>
                {a.full_name}
                {a.is_active ? '' : ' (inactive)'}
              </option>
            ))}
          </NativeSelect>
        </label>

        {/* key={q} resets the box when the address changes (Clear, Back, links) */}
        <form key={q} className="flex items-end gap-2 sm:col-span-2" onSubmit={handleSearch}>
          <label className="min-w-0 flex-1 space-y-1 text-sm font-medium">
            <span>Search</span>
            <Input
              name="q"
              type="search"
              defaultValue={q}
              placeholder="Ticket, subject, employee"
              maxLength={100}
            />
          </label>
          <Button type="submit">Search</Button>
        </form>

        {hasFilters && (
          <Button
            type="button"
            variant="ghost"
            className="self-end justify-self-start"
            onClick={() => setSearchParams({})}
          >
            Clear filters
          </Button>
        )}
      </div>

      {body}
    </div>
  )
}
