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
import ErrorState from '../components/ErrorState'
import LoadingState from '../components/LoadingState'
import NativeSelect from '../components/NativeSelect'
import PageHeader from '../components/PageHeader'
import SectionCard from '../components/SectionCard'
import StatCard from '../components/StatCard'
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
    <div className="rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{title}</TableHead>
            <TableHead>Created</TableHead>
            <TableHead>Resolved</TableHead>
            <TableHead>Active now</TableHead>
            <TableHead>Average time to resolve</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.name}>
              <TableCell>{r.name}</TableCell>
              <TableCell>{r.created}</TableCell>
              <TableCell>{r.resolved}</TableCell>
              <TableCell>{r.active_now}</TableCell>
              <TableCell>{duration(r.avg_resolution_seconds)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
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
      <span className="text-destructive" role="alert">
        {count.error}
      </span>
    )
  } else if (countData && tooMany) {
    countText = (
      <span className="text-destructive" role="alert">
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

  const sectionHeading = (title: string, kind: 'summary' | 'workload') => (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="m-0 text-lg font-semibold">{title}</h2>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => handleDownload(kind)}
        disabled={reportLoading || downloading !== null}
      >
        {downloading === kind ? 'Preparing...' : 'Download CSV'}
      </Button>
    </div>
  )

  let results
  if (!report) {
    results = <LoadingState label="Loading reports..." rows={4} />
  } else if (!reportLoading && report.error) {
    results = <ErrorState message={report.error} />
  } else if (summary && workload) {
    results = (
      <div className="space-y-6">
        <section className="space-y-3">
          {sectionHeading('Summary', 'summary')}

          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard value={summary.created_total} label="Created" />
            <StatCard value={summary.resolved_total} label="Resolved" />
            <StatCard
              value={duration(summary.avg_resolution_seconds)}
              label="Average time to resolve"
            />
          </div>
          <p className="text-sm text-muted-foreground">
            Created and Resolved count tickets in the date range. Resolved counts
            tickets that are resolved or closed now, by the day they were
            resolved. Active now means Open, In Progress or Pending right now.
            Priority and status are the current ones.
          </p>

          <SummaryTable title="Category" rows={summary.by_category} />
          <SummaryTable title="Priority" rows={summary.by_priority} />
          <SummaryTable title="Status" rows={summary.by_status} />
        </section>

        <section className="space-y-3">
          {sectionHeading('Administrator workload', 'workload')}
          <p className="text-sm text-muted-foreground">
            Tickets are credited to their current assignee. Active tickets are
            counted right now, and resolved tickets in the date range.
          </p>

          <div className="rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Administrator</TableHead>
                  <TableHead>Active tickets now</TableHead>
                  <TableHead>Resolved in range</TableHead>
                  <TableHead>Average time to resolve</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {workload.rows.map((w) => (
                  <TableRow
                    key={w.admin_pk ?? 'unassigned'}
                    className={w.is_active ? '' : 'text-muted-foreground'}
                  >
                    <TableCell>
                      {w.name}
                      {!w.is_active && ' (inactive)'}
                    </TableCell>
                    <TableCell>{w.active_now}</TableCell>
                    <TableCell>{w.resolved}</TableCell>
                    <TableCell>{duration(w.avg_resolution_seconds)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      </div>
    )
  } else {
    results = <LoadingState label="Loading reports..." rows={4} />
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        description="Dates are whole days in the company timezone, and the end date is included. The ticket export uses the same date range."
      />

      <section className="space-y-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Date range presets">
          {presets.map((p) => {
            const pressed = p.from === effectiveFrom && p.to === effectiveTo
            return (
              <Button
                key={p.key}
                type="button"
                size="sm"
                variant={pressed ? 'default' : 'outline'}
                aria-pressed={pressed}
                onClick={() => setRange(p.from, p.to)}
              >
                {p.label}
              </Button>
            )
          })}
          {dateFrom || dateTo ? (
            <Button type="button" size="sm" variant="ghost" onClick={resetRange}>
              Reset
            </Button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="w-full space-y-1 text-sm font-medium sm:w-44">
            <span>From</span>
            <Input
              type="date"
              value={effectiveFrom}
              max={effectiveTo || undefined}
              disabled={!effectiveFrom}
              onChange={(e) => {
                if (e.target.value) setRange(e.target.value, effectiveTo)
              }}
            />
          </label>
          <label className="w-full space-y-1 text-sm font-medium sm:w-44">
            <span>To</span>
            <Input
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
            <span className="pb-2 text-sm text-muted-foreground">
              {summary.days} day{summary.days === 1 ? '' : 's'}:{' '}
              {longDate(summary.date_from)} to {longDate(summary.date_to)}
            </span>
          )}
        </div>
        {rangeMessage && <ErrorState message={rangeMessage} />}
      </section>

      {actionError && <ErrorState message={actionError} />}

      <div className={cn(reportLoading && report && 'opacity-50 transition-opacity')}>
        {results}
      </div>

      <SectionCard title="Ticket export">
        <p className="text-sm text-muted-foreground">
          Tickets created in the date range, oldest first, filtered like the
          ticket list. The CSV has no comments or attachments. Every download is
          recorded in the audit log.
        </p>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-sm font-medium">
            <span>Status</span>
            <NativeSelect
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
            </NativeSelect>
          </label>

          <label className="space-y-1 text-sm font-medium">
            <span>Priority</span>
            <NativeSelect
              value={priority}
              onChange={(e) => updateFilter({ priority: e.target.value })}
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
              onChange={(e) => updateFilter({ category_id: e.target.value })}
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
            </NativeSelect>
          </label>

          {/* key={q} resets the box when the address changes (Clear, Back, links) */}
          <form
            key={q}
            className="flex items-end gap-2 sm:col-span-2 lg:col-span-4 lg:max-w-md"
            onSubmit={handleSearch}
          >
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
            <div className="sm:col-span-2 lg:col-span-4">
              <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            </div>
          )}
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={includeText}
            onChange={(e) => setIncludeText(e.target.checked)}
          />
          Include description and resolution notes (long text)
        </label>

        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Button type="button" onClick={() => handleDownload('tickets')} disabled={!canDownload}>
            {downloading === 'tickets' ? 'Preparing...' : 'Download CSV'}
          </Button>
          <span className={cn(countLoading && count && 'opacity-50')}>{countText}</span>
        </div>
      </SectionCard>
    </div>
  )
}
