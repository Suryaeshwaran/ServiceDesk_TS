import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAdmin } from '../adminContext'
import { getAuditFilters, getAuditLogs, getLookups } from '../api/adminPortal'
import { ApiError } from '../api/client'
import type {
  AdminLookups,
  AuditFilterOptions,
  AuditLogEntry,
  AuditLogPage,
} from '../types/admin'
import EmptyState from '../components/EmptyState'
import ErrorState from '../components/ErrorState'
import LoadingState from '../components/LoadingState'
import NativeSelect from '../components/NativeSelect'
import PageHeader from '../components/PageHeader'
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
  page?: AuditLogPage
  error?: string
}

function humanize(code: string): string {
  const text = code.replace(/_/g, ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function formatTime(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'medium',
  })
}

function EntityCell({ entry }: { entry: AuditLogEntry }) {
  // For these entity types the entity ID is a ticket number
  const isTicket =
    entry.entity_type === 'ticket' || entry.entity_type === 'ticket_attachment'

  return (
    <>
      <div className="text-muted-foreground">{humanize(entry.entity_type)}</div>
      {entry.entity_id &&
        (isTicket ? (
          <Link
            to={`/admin/tickets/${entry.entity_id}`}
            className="font-medium text-primary hover:underline"
          >
            {entry.entity_id}
          </Link>
        ) : (
          <div>{entry.entity_id}</div>
        ))}
    </>
  )
}

function DetailsCell({ entry }: { entry: AuditLogEntry }) {
  const details = entry.details ?? {}
  const hasDetails = Object.keys(details).length > 0

  if (!hasDetails && !entry.user_agent) {
    return <span className="text-muted-foreground">-</span>
  }

  return (
    <details className="group text-sm">
      <summary className="w-fit cursor-pointer rounded text-primary hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
        View
      </summary>
      {hasDetails && (
        <pre className="mt-2 max-w-full overflow-x-auto rounded-md border bg-muted p-2 text-xs">
          {JSON.stringify(details, null, 2)}
        </pre>
      )}
      {entry.user_agent && (
        <p className="m-0 mt-2 text-xs break-words text-muted-foreground">
          Browser: {entry.user_agent}
        </p>
      )}
    </details>
  )
}

export default function AdminAuditPage() {
  const { sessionExpired } = useAdmin()
  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.toString()

  const [result, setResult] = useState<Result | null>(null)
  const [options, setOptions] = useState<AuditFilterOptions | null>(null)
  const [lookups, setLookups] = useState<AdminLookups | null>(null)

  const action = searchParams.get('action') ?? ''
  const entityType = searchParams.get('entity_type') ?? ''
  const adminId = searchParams.get('admin_id') ?? ''
  const dateFrom = searchParams.get('date_from') ?? ''
  const dateTo = searchParams.get('date_to') ?? ''
  const q = searchParams.get('q') ?? ''
  const hasFilters = Boolean(action || entityType || adminId || dateFrom || dateTo || q)

  useEffect(() => {
    let cancelled = false

    Promise.all([getAuditFilters(), getLookups()])
      .then(([filterOptions, lookupData]) => {
        if (cancelled) return
        setOptions(filterOptions)
        setLookups(lookupData)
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

    getAuditLogs(query)
      .then((page) => {
        if (!cancelled) setResult({ query, page })
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          sessionExpired()
          return
        }

        let message = 'Unable to load the audit log. Please try again.'
        if (err instanceof ApiError && err.status === 422) {
          // Our own messages are readable; generic validation errors are not
          message =
            err.message !== 'Request failed'
              ? err.message
              : 'Some of the filters in the address are not valid.'
        }
        setResult({ query, error: message })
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

  function renderPage(page: AuditLogPage) {
    const totalPages = Math.max(1, Math.ceil(page.total / page.page_size))
    const from = page.total === 0 ? 0 : (page.page - 1) * page.page_size + 1
    const to = Math.min(page.page * page.page_size, page.total)

    if (page.items.length === 0) {
      return page.total === 0 ? (
        <EmptyState title="No entries match these filters." />
      ) : (
        <EmptyState
          title="There are no entries on this page."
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
        <p className="m-0 mb-3 text-sm text-muted-foreground">
          Showing {from}&ndash;{to} of {page.total} entries
        </p>

        <div className={cn(loading && 'opacity-50 transition-opacity')}>
          <ul className="m-0 list-none space-y-3 p-0 xl:hidden">
            {page.items.map((e) => (
              <li key={e.id} className="space-y-2 rounded-xl border bg-card p-4 text-left text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium" title={e.action}>
                    {humanize(e.action)}
                  </span>
                  <span className="text-muted-foreground">{formatTime(e.created_at)}</span>
                </div>
                <div className="break-words">
                  {e.actor ?? <span className="text-muted-foreground">Unknown</span>}
                  {e.ip_address && (
                    <span className="text-muted-foreground"> &middot; {e.ip_address}</span>
                  )}
                </div>
                <div className="break-words">
                  <EntityCell entry={e} />
                </div>
                <DetailsCell entry={e} />
              </li>
            ))}
          </ul>

          <div className="hidden rounded-xl border bg-card xl:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>Who</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Entity</TableHead>
                  <TableHead>IP address</TableHead>
                  <TableHead>Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.items.map((e) => (
                  <TableRow key={e.id} className="align-top">
                    <TableCell className="whitespace-nowrap">{formatTime(e.created_at)}</TableCell>
                    <TableCell className="whitespace-normal">
                      {e.actor ?? <span className="text-muted-foreground">Unknown</span>}
                    </TableCell>
                    <TableCell className="whitespace-normal" title={e.action}>
                      {humanize(e.action)}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <EntityCell entry={e} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{e.ip_address ?? '-'}</TableCell>
                    <TableCell className="max-w-72 whitespace-normal">
                      <DetailsCell entry={e} />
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
    body = <LoadingState label="Loading audit log..." rows={5} />
  } else if (!loading && result.error) {
    body = <ErrorState message={result.error} />
  } else if (result.page) {
    body = renderPage(result.page)
  } else {
    body = <LoadingState label="Loading audit log..." rows={5} />
  }

  return (
    <div>
      <PageHeader
        title="Audit log"
        description="A read-only record of sign-ins, ticket changes and other important actions. Dates use the company timezone."
      />

      <div className="mb-4 grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 xl:items-end">
        <label className="space-y-1 text-sm font-medium">
          <span>Action</span>
          <NativeSelect value={action} onChange={(e) => updateParams({ action: e.target.value })}>
            <option value="">All actions</option>
            {options?.actions.map((a) => (
              <option key={a} value={a}>
                {humanize(a)}
              </option>
            ))}
          </NativeSelect>
        </label>

        <label className="space-y-1 text-sm font-medium">
          <span>Entity type</span>
          <NativeSelect
            value={entityType}
            onChange={(e) => updateParams({ entity_type: e.target.value })}
          >
            <option value="">All types</option>
            {options?.entity_types.map((t) => (
              <option key={t} value={t}>
                {humanize(t)}
              </option>
            ))}
          </NativeSelect>
        </label>

        <label className="space-y-1 text-sm font-medium">
          <span>Administrator</span>
          <NativeSelect value={adminId} onChange={(e) => updateParams({ admin_id: e.target.value })}>
            <option value="">Anyone</option>
            {lookups?.admins.map((a) => (
              <option key={a.id} value={String(a.id)}>
                {a.full_name}
                {a.is_active ? '' : ' (inactive)'}
              </option>
            ))}
          </NativeSelect>
        </label>

        <label className="space-y-1 text-sm font-medium">
          <span>From</span>
          <Input
            type="date"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(e) => updateParams({ date_from: e.target.value })}
          />
        </label>

        <label className="space-y-1 text-sm font-medium">
          <span>To</span>
          <Input
            type="date"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(e) => updateParams({ date_to: e.target.value })}
          />
        </label>

        {/* key={q} resets the box when the address changes (Clear, Back, links) */}
        <form key={q} className="flex items-end gap-2 sm:col-span-2 xl:col-span-1" onSubmit={handleSearch}>
          <label className="min-w-0 flex-1 space-y-1 text-sm font-medium">
            <span>Search</span>
            <Input
              name="q"
              type="search"
              defaultValue={q}
              placeholder="Ticket, admin ID, IP address"
              maxLength={100}
            />
          </label>
          <Button type="submit">Search</Button>
        </form>

        {hasFilters && (
          <div className="sm:col-span-2 lg:col-span-3 xl:col-span-6">
            <Button type="button" variant="outline" size="sm" onClick={() => setSearchParams({})}>
              Clear filters
            </Button>
          </div>
        )}
      </div>

      {body}
    </div>
  )
}
