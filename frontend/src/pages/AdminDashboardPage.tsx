import { useEffect, useState } from 'react'
import { useAdmin } from '../adminContext'
import { getDashboard } from '../api/adminPortal'
import { ApiError } from '../api/client'
import { PRIORITIES, STATUSES } from '../ticketOptions'
import type { DashboardSummary } from '../types/admin'
import DashboardStatistics from '../components/DashboardStatistics'
import ErrorState from '@/components/ErrorState'
import LoadingState from '@/components/LoadingState'
import PageHeader from '@/components/PageHeader'
import PriorityBadge from '@/components/PriorityBadge'
import StatCard from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'

function ticketsUrl(params: Record<string, string>): string {
  const query = new URLSearchParams(params).toString()
  return query ? `/admin/tickets?${query}` : '/admin/tickets'
}

export default function AdminDashboardPage() {
  const { sessionExpired } = useAdmin()

  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    getDashboard()
      .then((data) => {
        if (!cancelled) setSummary(data)
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          sessionExpired()
        } else {
          setError('Unable to load the dashboard. Please try again.')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [sessionExpired])

  if (loading) return <LoadingState label="Loading dashboard..." rows={5} />
  if (error || !summary) {
    return <ErrorState message={error ?? 'Unable to load the dashboard.'} />
  }

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader title="Dashboard" />

      <section className="grid gap-3 sm:grid-cols-3">
        <StatCard to={ticketsUrl({})} value={summary.total} label="Total tickets" />
        <StatCard
          to={ticketsUrl({ status: 'Active', assignee: 'unassigned' })}
          value={summary.unassigned}
          label="Unassigned"
        />
        <StatCard
          to={ticketsUrl({ status: 'Active', assignee: 'me' })}
          value={summary.assigned_to_me}
          label="Assigned to me"
        />
      </section>
      <p className="mt-2 text-sm text-muted-foreground">
        Unassigned, assigned to me and the priority counts cover active tickets
        only: Open, In Progress and Pending. Click a card to see its tickets.
      </p>

      <h2 className="mt-6 mb-2 text-lg font-semibold">By status</h2>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {STATUSES.map((s) => (
          <StatCard
            key={s}
            to={ticketsUrl({ status: s })}
            value={summary.by_status[s] ?? 0}
            label={<StatusBadge status={s} />}
          />
        ))}
      </section>

      <h2 className="mt-6 mb-2 text-lg font-semibold">Active tickets by priority</h2>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {PRIORITIES.map((p) => (
          <StatCard
            key={p}
            to={ticketsUrl({ status: 'Active', priority: p })}
            value={summary.active_by_priority[p] ?? 0}
            label={<PriorityBadge priority={p} />}
          />
        ))}
      </section>
      <DashboardStatistics />
    </div>
  )
}
