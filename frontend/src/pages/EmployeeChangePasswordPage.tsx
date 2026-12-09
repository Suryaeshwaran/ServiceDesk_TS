import { CircleCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../api/client'
import { changeEmployeePassword } from '../api/employeeAuth'
import { useEmployee } from '../employeeContext'
import ErrorState from '@/components/ErrorState'
import PageHeader from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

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
    <div className="mx-auto w-full max-w-md text-left">
      <PageHeader
        title="Change my password"
        description="Your other sessions will be signed out. This one stays signed in."
      />
      <Card>
        <CardContent>
          <form className="space-y-4" onSubmit={handleSubmit}>
            <div className="space-y-2">
              <Label htmlFor="current-password">Current password</Label>
              <Input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={current}
                maxLength={128}
                onChange={(e) => setCurrent(e.target.value)}
                disabled={busy}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-password">New password (8 to 128 characters)</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={next}
                maxLength={128}
                onChange={(e) => setNext(e.target.value)}
                disabled={busy}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm-password">Confirm new password</Label>
              <Input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirm}
                maxLength={128}
                onChange={(e) => setConfirm(e.target.value)}
                disabled={busy}
                required
              />
            </div>

            {error && <ErrorState message={error} />}
            {done && (
              <p
                role="status"
                className="flex items-center gap-3 rounded-lg border border-success/40 bg-success/10 px-4 py-3 text-sm text-success"
              >
                <CircleCheck aria-hidden="true" className="size-5 shrink-0" />
                Your password was changed. Your other sessions were signed out.
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" asChild>
                <Link to="/portal">Back to portal</Link>
              </Button>
              <Button
                type="submit"
                disabled={busy || current === '' || next === '' || confirm === ''}
              >
                {busy ? 'Saving...' : 'Change password'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
