import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAdmin } from '../adminContext'
import { getStatistics } from '../api/adminPortal'
import { ApiError } from '../api/client'
import { longDate, parseDay, shortDate } from '../dayUtils'
import type { DashboardStatistics as StatisticsData } from '../types/admin'
import BarList, { type BarItem } from './BarList'
import DailyChart from './DailyChart'
import './DashboardStatistics.css'

const PERIODS = [7, 30, 90]

function parseDays(value: string | null): number {
  const n = Number(value)
  return PERIODS.includes(n) ? n : 30
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return 'under 1 min'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    const rest = minutes % 60
    return rest ? `${hours} h ${rest} min` : `${hours} h`
  }
  const days = Math.floor(hours / 24)
  const restHours = hours % 24
  return restHours ? `${days} d ${restHours} h` : `${days} d`
}

// Calendar days between a ticket's creation and "today" (the server's date)
function ageLabel(endDay: string, createdAt: string): string {
  const created = new Date(createdAt)
  const createdMidnight = new Date(
    created.getFullYear(),
    created.getMonth(),
    created.getDate(),
  )
  const days = Math.round(
    (parseDay(endDay).getTime() - createdMidnight.getTime()) / 86_400_000,
  )
  if (days <= 0) return 'today'
  if (days === 1) return '1 day ago'
  return `${days} days ago`
}

function StatisticsBody({ stats }: { stats: StatisticsData }) {
  const categoryItems: BarItem[] = stats.by_category.map((c) => ({
    key: c.category_id,
    label: c.name,
    value: c.created,
    note: `${c.active} active now${c.is_active ? '' : ', inactive category'}`,
    to: `/admin/tickets?category_id=${c.category_id}`,
    muted: !c.is_active,
  }))

  const workloadItems: BarItem[] = stats.workload.map((w) => ({
    key: w.admin_id ?? 'unassigned',
    label: w.name,
    value: w.active_tickets,
    note: w.is_active ? undefined : 'inactive',
    to:
      w.admin_id === null
        ? '/admin/tickets?status=Active&assignee=unassigned'
        : `/admin/tickets?status=Active&assignee=${w.admin_id}`,
    muted: !w.is_active,
  }))

  const activeDays = stats.daily.filter((d) => d.created > 0 || d.resolved > 0)

  return (
    <>
      <p className="dash-stats__muted">
        {longDate(stats.start_date)} to {longDate(stats.end_date)}, in the
        company timezone.
      </p>

      <div className="admin-dashboard__cards">
        <div className="admin-dashboard__card">
          <span className="admin-dashboard__number">{stats.created_total}</span>
          <span>Created</span>
        </div>
        <div className="admin-dashboard__card">
          <span className="admin-dashboard__number">{stats.resolved_total}</span>
          <span>Resolved</span>
        </div>
        <div className="admin-dashboard__card">
          <span className="admin-dashboard__number">
            {stats.avg_resolution_seconds === null
              ? '-'
              : formatDuration(stats.avg_resolution_seconds)}
          </span>
          <span>Average time to resolve</span>
        </div>
      </div>
      <p className="dash-stats__muted">
        Resolved counts tickets that are resolved or closed now, on the day
        they were resolved.
      </p>

      <h3>Created and resolved per day</h3>
      <div className="dash-stats__legend">
        <span>
          <i className="dash-stats__swatch dash-stats__swatch--created" /> Created
        </span>
        <span>
          <i className="dash-stats__swatch dash-stats__swatch--resolved" /> Resolved
        </span>
      </div>
      <DailyChart days={stats.daily} />

      <details className="dash-stats__table">
        <summary>View as table</summary>
        {activeDays.length === 0 ? (
          <p>No tickets were created or resolved in this period.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Day</th>
                <th>Created</th>
                <th>Resolved</th>
              </tr>
            </thead>
            <tbody>
              {activeDays.map((d) => (
                <tr key={d.day}>
                  <td>{shortDate(d.day)}</td>
                  <td>{d.created}</td>
                  <td>{d.resolved}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="dash-stats__muted">Days with no tickets are left out.</p>
      </details>

      <div className="dash-stats__columns">
        <div>
          <h3>Tickets by category</h3>
          <p className="dash-stats__muted">
            Bars show tickets created in this period. A link opens all tickets
            of that category.
          </p>
          <BarList items={categoryItems} emptyText="No categories yet." />
        </div>
        <div>
          <h3>Active tickets per administrator</h3>
          <p className="dash-stats__muted">
            Open, In Progress and Pending tickets right now.
          </p>
          <BarList items={workloadItems} emptyText="No administrators." />
        </div>
      </div>

      <h3>Oldest active tickets</h3>
      {stats.oldest_active.length === 0 ? (
        <p>There are no active tickets.</p>
      ) : (
        <ul className="dash-stats__oldest">
          {stats.oldest_active.map((t) => (
            <li key={t.ticket_number}>
              <Link to={`/admin/tickets/${t.ticket_number}`}>{t.ticket_number}</Link>{' '}
              {t.subject}
              <div className="dash-stats__muted">
                {t.status} &middot; {t.priority} &middot;{' '}
                {t.assigned_admin_name ?? 'Unassigned'} &middot; raised{' '}
                {ageLabel(stats.end_date, t.created_at)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

interface Result {
  days: number
  stats?: StatisticsData
  error?: string
}

export default function DashboardStatistics() {
  const { sessionExpired } = useAdmin()
  const [searchParams, setSearchParams] = useSearchParams()
  const days = parseDays(searchParams.get('days'))

  const [result, setResult] = useState<Result | null>(null)

  useEffect(() => {
    let cancelled = false

    getStatistics(days)
      .then((stats) => {
        if (!cancelled) setResult({ days, stats })
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          sessionExpired()
          return
        }
        setResult({ days, error: 'Unable to load statistics. Please try again.' })
      })

    return () => {
      cancelled = true
    }
  }, [days, sessionExpired])

  // The previous results stay on screen (dimmed) while a new period loads
  const loading = result?.days !== days

  function choosePeriod(value: number) {
    setSearchParams(value === 30 ? {} : { days: String(value) })
  }

  let body
  if (!result) {
    body = <p>Loading statistics...</p>
  } else if (!loading && result.error) {
    body = (
      <p className="dash-stats__error" role="alert">
        {result.error}
      </p>
    )
  } else if (result.stats) {
    body = <StatisticsBody stats={result.stats} />
  } else {
    body = <p>Loading statistics...</p>
  }

  return (
    <section className="dash-stats">
      <h2>Statistics</h2>
      <div className="dash-stats__periods" role="group" aria-label="Period">
        {PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={p === days}
            onClick={() => choosePeriod(p)}
          >
            Last {p} days
          </button>
        ))}
      </div>
      <div className={loading && result ? 'dash-stats__body is-loading' : 'dash-stats__body'}>
        {body}
      </div>
    </section>
  )
}
