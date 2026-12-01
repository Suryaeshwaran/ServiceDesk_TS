import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError, getCurrentAdmin, logout } from '../api/adminAuth'
import type { AdminPublic } from '../types/admin'


export default function AdminDashboardPage() {
  const navigate = useNavigate()
  const [admin, setAdmin] = useState<AdminPublic | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    async function load() {
      try {
        const data = await getCurrentAdmin()
        if (!cancelled) setAdmin(data)
      } catch (err) {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          navigate('/admin', { replace: true })
        } else {
          setError('Unable to load your session. Please try again.')
        }
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [navigate])

    async function handleLogout() {
    try {
      await logout()
    } catch {
      // Even if the request fails, send the user back to the login page
    }
    navigate('/admin', { replace: true })
  }

  if (error) return <p role="alert">{error}</p>
  if (!admin) return <p>Loading...</p>

  return (
    <main style={{ padding: 24, textAlign: 'left' }}>
      <h1>Administrator Dashboard</h1>
      <p>
        <button type="button" onClick={handleLogout}>
          Log out
        </button>
        Signed in as {admin.full_name} ({admin.admin_id}), role: {admin.role_name}
      </p>
    </main>
  )
}
