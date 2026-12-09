import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '../adminContext'
import { changeOwnPassword } from '../api/adminPortal'
import { ApiError } from '../api/client'
import ErrorState from '../components/ErrorState'
import PageHeader from '../components/PageHeader'
import SuccessNotice from '../components/SuccessNotice'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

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
    <div className="max-w-md">
      <PageHeader
        title="Change my password"
        description="Your other sessions will be signed out. This one stays signed in."
      />

      <form className="space-y-4 rounded-xl border bg-card p-4" onSubmit={handleSubmit}>
        <label className="block space-y-1 text-sm font-medium">
          <span>Current password</span>
          <Input
            type="password"
            autoComplete="current-password"
            value={current}
            maxLength={128}
            onChange={(e) => setCurrent(e.target.value)}
            disabled={busy}
          />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>New password (8 to 128 characters)</span>
          <Input
            type="password"
            autoComplete="new-password"
            value={next}
            maxLength={128}
            onChange={(e) => setNext(e.target.value)}
            disabled={busy}
          />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>Confirm new password</span>
          <Input
            type="password"
            autoComplete="new-password"
            value={confirm}
            maxLength={128}
            onChange={(e) => setConfirm(e.target.value)}
            disabled={busy}
          />
        </label>

        {error && <ErrorState message={error} />}
        {done && (
          <SuccessNotice>Your password was changed. Your other sessions were signed out.</SuccessNotice>
        )}

        <Button type="submit" disabled={busy || current === '' || next === '' || confirm === ''}>
          {busy ? 'Saving...' : 'Change password'}
        </Button>
      </form>

      <p className="mt-4 text-sm">
        <Link to="/admin/admins" className="text-primary hover:underline">
          Back to administrators
        </Link>
      </p>
    </div>
  )
}
