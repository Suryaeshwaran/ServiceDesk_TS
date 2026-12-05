import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '../adminContext'
import { getDashboard } from '../api/adminPortal'
import { ApiError } from '../api/client'
import { PRIORITIES, STATUSES } from '../ticketOptions'
import type { DashboardSummary } from '../types/admin'
import './AdminDashboardPage.css'
import DashboardStatistics from '../components/DashboardStatistics'

function ticketsUrl(params: Record<string, string>): string {
  const query = new URLSearchParams(params).toString()
  return query ? `/admin/tickets?${query}` : '/admin/tickets'
}

function Card({ to, count, label }: { to: string; count: number; label: string }) {
  return (
    <Link to={to} className="admin-dashboard__card">
      <span className="admin-dashboard__number">{count}</span>
      <span>{label}</span>
    </Link>
  )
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

  if (loading) return <p>Loading dashboard...</p>
  if (error || !summary) {
    return (
      <p className="admin-dashboard__error" role="alert">
        {error ?? 'Unable to load the dashboard.'}
      </p>
    )
  }

  return (
    <div className="admin-dashboard">
      <h1>Dashboard</h1>

      <section className="admin-dashboard__cards">
        <Card to={ticketsUrl({})} count={summary.total} label="Total tickets" />
        <Card
          to={ticketsUrl({ status: 'Active', assignee: 'unassigned' })}
          count={summary.unassigned}
          label="Unassigned"
        />
        <Card
          to={ticketsUrl({ status: 'Active', assignee: 'me' })}
          count={summary.assigned_to_me}
          label="Assigned to me"
        />
      </section>
      <p className="admin-dashboard__hint">
        Unassigned, assigned to me and the priority counts cover active tickets
        only: Open, In Progress and Pending. Click a card to see its tickets.
      </p>

      <h2>By status</h2>
      <section className="admin-dashboard__cards">
        {STATUSES.map((s) => (
          <Card
            key={s}
            to={ticketsUrl({ status: s })}
            count={summary.by_status[s] ?? 0}
            label={s}
          />
        ))}
      </section>

      <h2>Active tickets by priority</h2>
      <section className="admin-dashboard__cards">
        {PRIORITIES.map((p) => (
          <Card
            key={p}
            to={ticketsUrl({ status: 'Active', priority: p })}
            count={summary.active_by_priority[p] ?? 0}
            label={p}
          />
        ))}
      </section>
      <DashboardStatistics />
    </div>
  )
}