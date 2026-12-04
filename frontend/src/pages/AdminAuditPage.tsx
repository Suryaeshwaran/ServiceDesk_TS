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
import './AdminAuditPage.css'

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
      <div className="admin-audit__muted">{humanize(entry.entity_type)}</div>
      {entry.entity_id &&
        (isTicket ? (
          <Link to={`/admin/tickets/${entry.entity_id}`}>{entry.entity_id}</Link>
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
    return <span className="admin-audit__muted">-</span>
  }

  return (
    <details className="admin-audit__details">
      <summary>View</summary>
      {hasDetails && <pre>{JSON.stringify(details, null, 2)}</pre>}
      {entry.user_agent && (
        <p className="admin-audit__muted">Browser: {entry.user_agent}</p>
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
        <p>No entries match these filters.</p>
      ) : (
        <p>
          There are no entries on this page.{' '}
          <button type="button" onClick={() => updateParams({ page: '' })}>
            Go to the first page
          </button>
        </p>
      )
    }

    return (
      <>
        <p className="admin-audit__summary">
          Showing {from}&ndash;{to} of {page.total} entries
        </p>

        <div className={`admin-audit__table-wrap${loading ? ' is-loading' : ''}`}>
          <table className="admin-audit__table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Who</th>
                <th>Action</th>
                <th>Entity</th>
                <th>IP address</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((e) => (
                <tr key={e.id}>
                  <td className="admin-audit__nowrap">{formatTime(e.created_at)}</td>
                  <td>
                    {e.actor ?? <span className="admin-audit__muted">Unknown</span>}
                  </td>
                  <td title={e.action}>{humanize(e.action)}</td>
                  <td>
                    <EntityCell entry={e} />
                  </td>
                  <td className="admin-audit__nowrap">{e.ip_address ?? '-'}</td>
                  <td>
                    <DetailsCell entry={e} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="admin-audit__pager">
          <button
            type="button"
            disabled={page.page <= 1}
            onClick={() =>
              updateParams({
                page: page.page - 1 > 1 ? String(page.page - 1) : '',
              })
            }
          >
            Previous
          </button>
          <span>
            Page {page.page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page.page >= totalPages}
            onClick={() => updateParams({ page: String(page.page + 1) })}
          >
            Next
          </button>
        </div>
      </>
    )
  }

  let body
  if (!result) {
    body = <p>Loading audit log...</p>
  } else if (!loading && result.error) {
    body = (
      <p className="admin-audit__error" role="alert">
        {result.error}
      </p>
    )
  } else if (result.page) {
    body = renderPage(result.page)
  } else {
    body = <p>Loading audit log...</p>
  }

  return (
    <div className="admin-audit">
      <h1>Audit log</h1>
      <p className="admin-audit__muted">
        A read-only record of sign-ins, ticket changes and other important
        actions. Dates use the company timezone.
      </p>

      <div className="admin-audit__filters">
        <label className="admin-audit__field">
          <span>Action</span>
          <select
            value={action}
            onChange={(e) => updateParams({ action: e.target.value })}
          >
            <option value="">All actions</option>
            {options?.actions.map((a) => (
              <option key={a} value={a}>
                {humanize(a)}
              </option>
            ))}
          </select>
        </label>

        <label className="admin-audit__field">
          <span>Entity type</span>
          <select
            value={entityType}
            onChange={(e) => updateParams({ entity_type: e.target.value })}
          >
            <option value="">All types</option>
            {options?.entity_types.map((t) => (
              <option key={t} value={t}>
                {humanize(t)}
              </option>
            ))}
          </select>
        </label>

        <label className="admin-audit__field">
          <span>Administrator</span>
          <select
            value={adminId}
            onChange={(e) => updateParams({ admin_id: e.target.value })}
          >
            <option value="">Anyone</option>
            {lookups?.admins.map((a) => (
              <option key={a.id} value={String(a.id)}>
                {a.full_name}
                {a.is_active ? '' : ' (inactive)'}
              </option>
            ))}
          </select>
        </label>

        <label className="admin-audit__field">
          <span>From</span>
          <input
            type="date"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(e) => updateParams({ date_from: e.target.value })}
          />
        </label>

        <label className="admin-audit__field">
          <span>To</span>
          <input
            type="date"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(e) => updateParams({ date_to: e.target.value })}
          />
        </label>

        {/* key={q} resets the box when the address changes (Clear, Back, links) */}
        <form key={q} className="admin-audit__search" onSubmit={handleSearch}>
          <label className="admin-audit__field">
            <span>Search</span>
            <input
              name="q"
              type="search"
              defaultValue={q}
              placeholder="Ticket, admin ID, IP address"
              maxLength={100}
            />
          </label>
          <button type="submit">Search</button>
        </form>

        {hasFilters && (
          <button type="button" onClick={() => setSearchParams({})}>
            Clear filters
          </button>
        )}
      </div>

      {body}
    </div>
  )
}
