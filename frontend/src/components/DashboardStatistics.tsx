import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAdmin } from '../adminContext'
import { getStatistics } from '../api/adminPortal'
import { ApiError } from '../api/client'
import { longDate, parseDay, shortDate } from '../dayUtils'
import type { DashboardStatistics as StatisticsData } from '../types/admin'
import BarList, { type BarItem } from './BarList'
import DailyChart from './DailyChart'
import ErrorState from '@/components/ErrorState'
import LoadingState from '@/components/LoadingState'
import PriorityBadge from '@/components/PriorityBadge'
import SectionCard from '@/components/SectionCard'
import StatCard from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'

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
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {longDate(stats.start_date)} to {longDate(stats.end_date)}, in the
        company timezone.
      </p>

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard value={stats.created_total} label="Created" />
        <StatCard value={stats.resolved_total} label="Resolved" />
        <StatCard
          value={
            stats.avg_resolution_seconds === null
              ? '-'
              : formatDuration(stats.avg_resolution_seconds)
          }
          label="Average time to resolve"
        />
      </div>
      <p className="text-sm text-muted-foreground">
        Resolved counts tickets that are resolved or closed now, on the day
        they were resolved.
      </p>

      <SectionCard title="Created and resolved per day">
        <DailyChart days={stats.daily} />

        <details className="text-sm">
          <summary className="cursor-pointer text-primary">View as table</summary>
          {activeDays.length === 0 ? (
            <p className="mt-2">No tickets were created or resolved in this period.</p>
          ) : (
            <Table className="mt-2">
              <TableHeader>
                <TableRow>
                  <TableHead>Day</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead>Resolved</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {activeDays.map((d) => (
                  <TableRow key={d.day}>
                    <TableCell>{shortDate(d.day)}</TableCell>
                    <TableCell>{d.created}</TableCell>
                    <TableCell>{d.resolved}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <p className="mt-2 text-muted-foreground">Days with no tickets are left out.</p>
        </details>
      </SectionCard>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <SectionCard title="Tickets by category">
          <p className="text-sm text-muted-foreground">
            Bars show tickets created in this period. A link opens all tickets
            of that category.
          </p>
          <BarList items={categoryItems} emptyText="No categories yet." />
        </SectionCard>
        <SectionCard title="Active tickets per administrator">
          <p className="text-sm text-muted-foreground">
            Open, In Progress and Pending tickets right now.
          </p>
          <BarList items={workloadItems} emptyText="No administrators." />
        </SectionCard>
      </div>

      <SectionCard title="Oldest active tickets">
        {stats.oldest_active.length === 0 ? (
          <p className="text-sm text-muted-foreground">There are no active tickets.</p>
        ) : (
          <ul className="divide-y">
            {stats.oldest_active.map((t) => (
              <li key={t.ticket_number} className="space-y-1 py-3 first:pt-0 last:pb-0">
                <p className="break-words">
                  <Link
                    to={`/admin/tickets/${t.ticket_number}`}
                    className="font-medium whitespace-nowrap text-primary hover:underline"
                  >
                    {t.ticket_number}
                  </Link>{' '}
                  {t.subject}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <StatusBadge status={t.status} />
                  <PriorityBadge priority={t.priority} />
                  <span>
                    {t.assigned_admin_name ?? 'Unassigned'} &middot; raised{' '}
                    {ageLabel(stats.end_date, t.created_at)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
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
    body = <LoadingState label="Loading statistics..." />
  } else if (!loading && result.error) {
    body = <ErrorState message={result.error} />
  } else if (result.stats) {
    body = <StatisticsBody stats={result.stats} />
  } else {
    body = <LoadingState label="Loading statistics..." />
  }

  return (
    <section className="mt-8 space-y-3">
      <h2 className="m-0 text-lg font-semibold">Statistics</h2>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
        {PERIODS.map((p) => (
          <Button
            key={p}
            type="button"
            size="sm"
            variant={p === days ? 'default' : 'outline'}
            aria-pressed={p === days}
            onClick={() => choosePeriod(p)}
          >
            Last {p} days
          </Button>
        ))}
      </div>
      <div className={cn('transition-opacity', loading && result && 'opacity-50')}>{body}</div>
    </section>
  )
}
