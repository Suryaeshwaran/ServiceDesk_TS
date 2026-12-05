import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '../adminContext'
import { changeOwnPassword } from '../api/adminPortal'
import { ApiError } from '../api/client'
import './AdminAccountsPage.css'

// Convenience checks only; the server enforces the real rules
const MIN_PASSWORD = 8
const MAX_PASSWORD = 128

export default function AdminChangePasswordPage() {
  const { sessionExpired } = useAdmin()

  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setDone(false)

    if (next !== confirm) {
      setError('The new passwords do not match.')
      return
    }
    if (next.length < MIN_PASSWORD || next.length > MAX_PASSWORD) {
      setError(`The new password must be ${MIN_PASSWORD} to ${MAX_PASSWORD} characters.`)
      return
    }

    setBusy(true)
    try {
      await changeOwnPassword(current, next)
      setDone(true)
      setCurrent('')
      setNext('')
      setConfirm('')
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        sessionExpired()
        return
      }
      if (err instanceof ApiError) {
        setError(
          err.status === 422 && err.message === 'Request failed'
            ? 'Please check the passwords and try again.'
            : err.message,
        )
      } else {
        setError('Unable to change the password. Please try again.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="admin-accounts">
      <h1>Change my password</h1>
      <p className="admin-accounts__hint">
        Your other sessions will be signed out. This one stays signed in.
      </p>

      <form className="admin-accounts__form-narrow" onSubmit={handleSubmit}>
        <label className="admin-accounts__field">
          <span>Current password</span>
          <input
            type="password"
            autoComplete="current-password"
            value={current}
            maxLength={128}
            onChange={(e) => setCurrent(e.target.value)}
            disabled={busy}
          />
        </label>
        <label className="admin-accounts__field">
          <span>New password (8 to 128 characters)</span>
          <input
            type="password"
            autoComplete="new-password"
            value={next}
            maxLength={128}
            onChange={(e) => setNext(e.target.value)}
            disabled={busy}
          />
        </label>
        <label className="admin-accounts__field">
          <span>Confirm new password</span>
          <input
            type="password"
            autoComplete="new-password"
            value={confirm}
            maxLength={128}
            onChange={(e) => setConfirm(e.target.value)}
            disabled={busy}
          />
        </label>

        {error && (
          <p className="admin-accounts__error" role="alert">
            {error}
          </p>
        )}
        {done && (
          <p className="admin-accounts__notice" role="status">
            Your password was changed. Your other sessions were signed out.
          </p>
        )}

        <button
          type="submit"
          disabled={busy || current === '' || next === '' || confirm === ''}
        >
          {busy ? 'Saving...' : 'Change password'}
        </button>
      </form>

      <p>
        <Link to="/admin/admins">Back to administrators</Link>
      </p>
    </div>
  )
}
