import { useCallback, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import type { AdminOutletContext } from '../adminContext'
import { ApiError, getCurrentAdmin, logout } from '../api/adminAuth'
import type { AdminPublic } from '../types/admin'
import './AdminLayout.css'

export default function AdminLayout() {
  const navigate = useNavigate()
  const [admin, setAdmin] = useState<AdminPublic | null>(null)
  const [error, setError] = useState<string | null>(null)

  const sessionExpired = useCallback(() => {
    navigate('/admin', { replace: true })
  }, [navigate])

  useEffect(() => {
    let cancelled = false

    getCurrentAdmin()
      .then((data) => {
        if (!cancelled) setAdmin(data)
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          sessionExpired()
        } else {
          setError('Unable to load your session. Please try again.')
        }
      })

    return () => {
      cancelled = true
    }
  }, [sessionExpired])

  async function handleLogout() {
    try {
      await logout()
    } catch {
      // Even if the request fails, send the user back to the login page
    }
    sessionExpired()
  }

  if (error) {
    return (
      <p className="admin-layout__error" role="alert">
        {error}
      </p>
    )
  }
  if (!admin) {
    return <p className="admin-layout__loading">Loading...</p>
  }

  const context: AdminOutletContext = { admin, sessionExpired }

  return (
    <div className="admin-layout">
      <header className="admin-layout__header">
        <strong className="admin-layout__brand">ServiceDesk Admin</strong>
        <nav className="admin-layout__nav">
          <NavLink to="/admin/dashboard">Dashboard</NavLink>
          <NavLink to="/admin/tickets">Tickets</NavLink>
          <NavLink to="/admin/reports">Reports</NavLink>
          <NavLink to="/admin/categories">Categories</NavLink>
          <NavLink to="/admin/admins">Admins</NavLink>
          <NavLink to="/admin/employees">Employees</NavLink>
          <NavLink to="/admin/audit">Audit Logs</NavLink>
        </nav>
        <div className="admin-layout__user">
          <span>
            {admin.full_name} ({admin.admin_id})
          </span>
           <Link to="/admin/account/password">Change password</Link>
          <button type="button" onClick={handleLogout}>
            Log out
          </button>
        </div>
      </header>
      <main className="admin-layout__main">
        <Outlet context={context} />
      </main>
    </div>
  )
}
