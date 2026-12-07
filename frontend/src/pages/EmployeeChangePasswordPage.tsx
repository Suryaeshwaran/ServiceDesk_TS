import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../api/client'
import { changeEmployeePassword } from '../api/employeeAuth'
import { useEmployee } from '../employeeContext'
import './EmployeeChangePasswordPage.css'

// Convenience checks only; the server enforces the real rules
const MIN_PASSWORD = 8
const MAX_PASSWORD = 128

export default function EmployeeChangePasswordPage() {
  const { sessionExpired } = useEmployee()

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
      await changeEmployeePassword(current, next)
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
        setError(err.message)
      } else {
        setError('Unable to change the password. Please try again.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="employee-password">
      <h1>Change my password</h1>
      <p className="employee-password__hint">
        Your other sessions will be signed out. This one stays signed in.
      </p>

      <form className="employee-password__form" onSubmit={handleSubmit}>
        <label htmlFor="current-password">Current password</label>
        <input
          id="current-password"
          type="password"
          autoComplete="current-password"
          value={current}
          maxLength={128}
          onChange={(e) => setCurrent(e.target.value)}
          disabled={busy}
          required
        />

        <label htmlFor="new-password">New password (8 to 128 characters)</label>
        <input
          id="new-password"
          type="password"
          autoComplete="new-password"
          value={next}
          maxLength={128}
          onChange={(e) => setNext(e.target.value)}
          disabled={busy}
          required
        />

        <label htmlFor="confirm-password">Confirm new password</label>
        <input
          id="confirm-password"
          type="password"
          autoComplete="new-password"
          value={confirm}
          maxLength={128}
          onChange={(e) => setConfirm(e.target.value)}
          disabled={busy}
          required
        />

        {error && (
          <p className="employee-password__error" role="alert">
            {error}
          </p>
        )}
        {done && (
          <p className="employee-password__notice" role="status">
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
        <Link to="/portal">Back to portal</Link>
      </p>
    </div>
  )
}
