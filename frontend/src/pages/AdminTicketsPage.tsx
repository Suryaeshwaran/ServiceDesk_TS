import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAdmin } from '../adminContext'
import { getLookups, getTickets } from '../api/adminPortal'
import { ApiError } from '../api/client'
import { formatDateTime } from '../format'
import { PRIORITIES, STATUSES } from '../ticketOptions'
import type { AdminLookups, AdminTicketPage } from '../types/admin'
import './AdminTicketsPage.css'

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
        <p>No tickets match these filters.</p>
      ) : (
        <p>
          There are no tickets on this page.{' '}
          <button type="button" onClick={() => updateParams({ page: '' })}>
            Go to the first page
          </button>
        </p>
      )
    }

    return (
      <>
        <p className="admin-tickets__summary">
          Showing {from}&ndash;{to} of {page.total} tickets
        </p>

        <div
          className={`admin-tickets__table-wrap${loading ? ' is-loading' : ''}`}
        >
          <table className="admin-tickets__table">
            <thead>
              <tr>
                <th>Ticket</th>
                <th>Subject</th>
                <th>Employee</th>
                <th>Category</th>
                <th>Status</th>
                <th>Priority</th>
                <th>Assigned to</th>
                <th>Raised</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((t) => (
                <tr key={t.ticket_number}>
                  <td>
                    <Link
                      to={`/admin/tickets/${t.ticket_number}`}
                      state={{ listQuery: query }}
                    >
                      {t.ticket_number}
                    </Link>
                  </td>
                  <td className="admin-tickets__subject">{t.subject}</td>
                  <td>
                    {t.employee_id} &middot; {t.employee_name}
                  </td>
                  <td>{t.category_name}</td>
                  <td>{t.status}</td>
                  <td>{t.priority}</td>
                  <td>
                    {t.assigned_admin_name ?? (
                      <span className="admin-tickets__muted">Unassigned</span>
                    )}
                  </td>
                  <td>{formatDateTime(t.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="admin-tickets__pager">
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
    body = <p>Loading tickets...</p>
  } else if (!loading && result.error) {
    body = (
      <p className="admin-tickets__error" role="alert">
        {result.error}
      </p>
    )
  } else if (result.page) {
    body = renderPage(result.page)
  } else {
    body = <p>Loading tickets...</p>
  }

  return (
    <div className="admin-tickets">
      <h1>Tickets</h1>

      <div className="admin-tickets__filters">
        <label className="admin-tickets__field">
          <span>Status</span>
          <select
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
          </select>
        </label>

        <label className="admin-tickets__field">
          <span>Priority</span>
          <select
            value={priority}
            onChange={(e) => updateParams({ priority: e.target.value })}
          >
            <option value="">All priorities</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>

        <label className="admin-tickets__field">
          <span>Category</span>
          <select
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
          </select>
        </label>

        <label className="admin-tickets__field">
          <span>Assigned to</span>
          <select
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
          </select>
        </label>

        {/* key={q} resets the box when the address changes (Clear, Back, links) */}
        <form
          key={q}
          className="admin-tickets__search"
          onSubmit={handleSearch}
        >
          <label className="admin-tickets__field">
            <span>Search</span>
            <input
              name="q"
              type="search"
              defaultValue={q}
              placeholder="Ticket, subject, employee"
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
