import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAdmin } from '../adminContext'
import {
  downloadReport,
  getLookups,
  getSummaryReport,
  getTicketExportCount,
  getWorkloadReport,
} from '../api/adminPortal'
import { ApiError } from '../api/client'
import { longDate } from '../dayUtils'
import { formatDuration } from '../format'
import { presetRanges } from '../reportDates'
import { PRIORITIES, STATUSES } from '../ticketOptions'
import type {
  AdminLookups,
  SummaryReport,
  SummaryRow,
  TicketExportCount,
  WorkloadReport,
} from '../types/admin'
import './AdminReportsPage.css'

interface ReportResult {
  key: string
  summary?: SummaryReport
  workload?: WorkloadReport
  error?: string
}

interface CountResult {
  key: string
  data?: TicketExportCount
  error?: string
}

function rangeQueryOf(from: string, to: string): string {
  const params = new URLSearchParams()
  if (from) params.set('date_from', from)
  if (to) params.set('date_to', to)
  return params.toString()
}

// Our own messages (range rules, row limit) are readable; generic ones are not
function describeError(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status === 422 && err.message !== 'Request failed') {
    return err.message
  }
  return fallback
}

function duration(seconds: number | null): string {
  return seconds === null ? '-' : formatDuration(seconds)
}

function SummaryTable({ title, rows }: { title: string; rows: SummaryRow[] }) {
  return (
    <div className="admin-reports__table-wrap">
      <table className="admin-reports__table">
        <thead>
          <tr>
            <th>{title}</th>
            <th>Created</th>
            <th>Resolved</th>
            <th>Active now</th>
            <th>Average time to resolve</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td>{r.name}</td>
              <td>{r.created}</td>
              <td>{r.resolved}</td>
              <td>{r.active_now}</td>
              <td>{duration(r.avg_resolution_seconds)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function AdminReportsPage() {
  const { sessionExpired } = useAdmin()
  const [searchParams, setSearchParams] = useSearchParams()

  const dateFrom = searchParams.get('date_from') ?? ''
  const dateTo = searchParams.get('date_to') ?? ''
  const status = searchParams.get('status') ?? ''
  const priority = searchParams.get('priority') ?? ''
  const categoryId = searchParams.get('category_id') ?? ''
  const assignee = searchParams.get('assignee') ?? ''
  const q = searchParams.get('q') ?? ''

  const rangeQuery = rangeQueryOf(dateFrom, dateTo)
  const exportQuery = searchParams.toString()

  const [today, setToday] = useState<string | null>(null)
  const [report, setReport] = useState<ReportResult | null>(null)
  const [count, setCount] = useState<CountResult | null>(null)
  const [lookups, setLookups] = useState<AdminLookups | null>(null)

  const [includeText, setIncludeText] = useState(false)
  const [downloading, setDownloading] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [rangeMessage, setRangeMessage] = useState<string | null>(null)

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

    Promise.all([getSummaryReport(rangeQuery), getWorkloadReport(rangeQuery)])
      .then(([summary, workload]) => {
        if (cancelled) return
        setToday(summary.today)
        setReport({ key: rangeQuery, summary, workload })
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          sessionExpired()
          return
        }
        setReport({
          key: rangeQuery,
          error: describeError(err, 'Unable to load the reports. Please try again.'),
        })
      })

    return () => {
      cancelled = true
    }
  }, [rangeQuery, sessionExpired])

  useEffect(() => {
    let cancelled = false

    getTicketExportCount(exportQuery)
      .then((data) => {
        if (!cancelled) setCount({ key: exportQuery, data })
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          sessionExpired()
          return
        }
        setCount({
          key: exportQuery,
          error: describeError(err, 'Unable to count the tickets. Please try again.'),
        })
      })

    return () => {
      cancelled = true
    }
  }, [exportQuery, sessionExpired])

  const reportLoading = report?.key !== rangeQuery
  const countLoading = count?.key !== exportQuery

  // Show the server's range when the address has none (the default range)
  const effectiveFrom = dateFrom || report?.summary?.date_from || ''
  const effectiveTo = dateTo || report?.summary?.date_to || ''
  const presets = today ? presetRanges(today) : []

  function setRange(from: string, to: string) {
    setRangeMessage(null)
    if (from > to) {
      setRangeMessage('The start date must not be after the end date.')
      return
    }
    const next = new URLSearchParams(searchParams)
    next.set('date_from', from)
    next.set('date_to', to)
    setSearchParams(next)
  }

  function resetRange() {
    setRangeMessage(null)
    const next = new URLSearchParams(searchParams)
    next.delete('date_from')
    next.delete('date_to')
    setSearchParams(next)
  }

  function updateFilter(changes: Record<string, string>) {
    const next = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setSearchParams(next)
  }

  function clearFilters() {
    const next = new URLSearchParams()
    if (dateFrom) next.set('date_from', dateFrom)
    if (dateTo) next.set('date_to', dateTo)
    setSearchParams(next)
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = String(new FormData(event.currentTarget).get('q') ?? '').trim()
    updateFilter({ q: value })
  }

  async function handleDownload(kind: 'summary' | 'workload' | 'tickets') {
    setActionError(null)
    setDownloading(kind)

    let query = rangeQuery
    if (kind === 'tickets') {
      const params = new URLSearchParams(searchParams)
      if (includeText) params.set('include_text', 'true')
      query = params.toString()
    }

    try {
      await downloadReport(`${kind}.csv`, query)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        sessionExpired()
      } else {
        setActionError(
          describeError(err, 'Unable to download the report. Please try again.'),
        )
      }
    } finally {
      setDownloading(null)
    }
  }

  const hasFilters = Boolean(status || priority || categoryId || assignee || q)
  const countData = count?.data
  const tooMany = countData ? countData.count > countData.limit : false
  const canDownload =
    Boolean(countData) &&
    !countLoading &&
    !tooMany &&
    (countData?.count ?? 0) > 0 &&
    downloading === null

  let countText
  if (!count) {
    countText = <span>Counting tickets...</span>
  } else if (!countLoading && count.error) {
    countText = (
      <span className="admin-reports__error" role="alert">
        {count.error}
      </span>
    )
  } else if (countData && tooMany) {
    countText = (
      <span className="admin-reports__error" role="alert">
        {countData.count.toLocaleString()} tickets match, which is more than the
        limit of {countData.limit.toLocaleString()}. Narrow the date range or the
        filters.
      </span>
    )
  } else if (countData) {
    countText = (
      <span>
        {countData.count === 0
          ? 'No tickets match.'
          : `${countData.count.toLocaleString()} ticket${countData.count === 1 ? '' : 's'} match.`}
      </span>
    )
  } else {
    countText = <span>Counting tickets...</span>
  }

  const summary = report?.summary
  const workload = report?.workload

  let results
  if (!report) {
    results = <p>Loading reports...</p>
  } else if (!reportLoading && report.error) {
    results = (
      <p className="admin-reports__error" role="alert">
        {report.error}
      </p>
    )
  } else if (summary && workload) {
    results = (
      <>
        <section className="admin-reports__section">
          <div className="admin-reports__heading">
            <h2>Summary</h2>
            <button
              type="button"
              onClick={() => handleDownload('summary')}
              disabled={reportLoading || downloading !== null}
            >
              {downloading === 'summary' ? 'Preparing...' : 'Download CSV'}
            </button>
          </div>

          <div className="admin-reports__cards">
            <div className="admin-reports__card">
              <span className="admin-reports__number">{summary.created_total}</span>
              <span>Created</span>
            </div>
            <div className="admin-reports__card">
              <span className="admin-reports__number">{summary.resolved_total}</span>
              <span>Resolved</span>
            </div>
            <div className="admin-reports__card">
              <span className="admin-reports__number">
                {duration(summary.avg_resolution_seconds)}
              </span>
              <span>Average time to resolve</span>
            </div>
          </div>
          <p className="admin-reports__muted">
            Created and Resolved count tickets in the date range. Resolved counts
            tickets that are resolved or closed now, by the day they were
            resolved. Active now means Open, In Progress or Pending right now.
            Priority and status are the current ones.
          </p>

          <SummaryTable title="Category" rows={summary.by_category} />
          <SummaryTable title="Priority" rows={summary.by_priority} />
          <SummaryTable title="Status" rows={summary.by_status} />
        </section>

        <section className="admin-reports__section">
          <div className="admin-reports__heading">
            <h2>Administrator workload</h2>
            <button
              type="button"
              onClick={() => handleDownload('workload')}
              disabled={reportLoading || downloading !== null}
            >
              {downloading === 'workload' ? 'Preparing...' : 'Download CSV'}
            </button>
          </div>
          <p className="admin-reports__muted">
            Tickets are credited to their current assignee. Active tickets are
            counted right now, and resolved tickets in the date range.
          </p>

          <div className="admin-reports__table-wrap">
            <table className="admin-reports__table">
              <thead>
                <tr>
                  <th>Administrator</th>
                  <th>Active tickets now</th>
                  <th>Resolved in range</th>
                  <th>Average time to resolve</th>
                </tr>
              </thead>
              <tbody>
                {workload.rows.map((w) => (
                  <tr
                    key={w.admin_pk ?? 'unassigned'}
                    className={w.is_active ? '' : 'admin-reports__row--inactive'}
                  >
                    <td>
                      {w.name}
                      {!w.is_active && ' (inactive)'}
                    </td>
                    <td>{w.active_now}</td>
                    <td>{w.resolved}</td>
                    <td>{duration(w.avg_resolution_seconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </>
    )
  } else {
    results = <p>Loading reports...</p>
  }

  return (
    <div className="admin-reports">
      <h1>Reports</h1>
      <p className="admin-reports__muted">
        Dates are whole days in the company timezone, and the end date is
        included. The ticket export uses the same date range.
      </p>

      <section className="admin-reports__range">
        <div className="admin-reports__presets" role="group" aria-label="Date range presets">
          {presets.map((p) => (
            <button
              key={p.key}
              type="button"
              aria-pressed={p.from === effectiveFrom && p.to === effectiveTo}
              onClick={() => setRange(p.from, p.to)}
            >
              {p.label}
            </button>
          ))}
          {dateFrom || dateTo ? (
            <button type="button" onClick={resetRange}>
              Reset
            </button>
          ) : null}
        </div>

        <div className="admin-reports__dates">
          <label className="admin-reports__field">
            <span>From</span>
            <input
              type="date"
              value={effectiveFrom}
              max={effectiveTo || undefined}
              disabled={!effectiveFrom}
              onChange={(e) => {
                if (e.target.value) setRange(e.target.value, effectiveTo)
              }}
            />
          </label>
          <label className="admin-reports__field">
            <span>To</span>
            <input
              type="date"
              value={effectiveTo}
              min={effectiveFrom || undefined}
              max={today ?? undefined}
              disabled={!effectiveTo}
              onChange={(e) => {
                if (e.target.value) setRange(effectiveFrom, e.target.value)
              }}
            />
          </label>
          {summary && (
            <span className="admin-reports__muted">
              {summary.days} day{summary.days === 1 ? '' : 's'}:{' '}
              {longDate(summary.date_from)} to {longDate(summary.date_to)}
            </span>
          )}
        </div>
        {rangeMessage && (
          <p className="admin-reports__error" role="alert">
            {rangeMessage}
          </p>
        )}
      </section>

      {actionError && (
        <p className="admin-reports__error" role="alert">
          {actionError}
        </p>
      )}

      <div className={reportLoading && report ? 'admin-reports__results is-loading' : 'admin-reports__results'}>
        {results}
      </div>

      <section className="admin-reports__section">
        <h2>Ticket export</h2>
        <p className="admin-reports__muted">
          Tickets created in the date range, oldest first, filtered like the
          ticket list. The CSV has no comments or attachments. Every download is
          recorded in the audit log.
        </p>

        <div className="admin-reports__filters">
          <label className="admin-reports__field">
            <span>Status</span>
            <select
              value={status}
              onChange={(e) => updateFilter({ status: e.target.value })}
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

          <label className="admin-reports__field">
            <span>Priority</span>
            <select
              value={priority}
              onChange={(e) => updateFilter({ priority: e.target.value })}
            >
              <option value="">All priorities</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>

          <label className="admin-reports__field">
            <span>Category</span>
            <select
              value={categoryId}
              onChange={(e) => updateFilter({ category_id: e.target.value })}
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

          <label className="admin-reports__field">
            <span>Assigned to</span>
            <select
              value={assignee}
              onChange={(e) => updateFilter({ assignee: e.target.value })}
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
          <form key={q} className="admin-reports__search" onSubmit={handleSearch}>
            <label className="admin-reports__field">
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
            <button type="button" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </div>

        <label className="admin-reports__check">
          <input
            type="checkbox"
            checked={includeText}
            onChange={(e) => setIncludeText(e.target.checked)}
          />
          Include description and resolution notes (long text)
        </label>

        <div className="admin-reports__export">
          <button type="button" onClick={() => handleDownload('tickets')} disabled={!canDownload}>
            {downloading === 'tickets' ? 'Preparing...' : 'Download CSV'}
          </button>
          <span className={countLoading && count ? 'admin-reports__dim' : ''}>
            {countText}
          </span>
        </div>
      </section>
    </div>
  )
}
