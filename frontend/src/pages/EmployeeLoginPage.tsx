import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError } from '../api/client'
import { loginEmployee } from '../api/employeeAuth'
import ErrorState from '@/components/ErrorState'
import LoginShell from '@/components/LoginShell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export default function EmployeeLoginPage() {
  const navigate = useNavigate()
  const [employeeId, setEmployeeId] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setLoading(true)

    try {
      await loginEmployee(employeeId.trim().toUpperCase(), password)
      navigate('/portal', { replace: true })
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to reach the server. Please try again.',
      )
      setPassword('')
    } finally {
      setLoading(false)
    }
  }

  return (
    <LoginShell
      title="IT Support"
      description="Sign in to raise or view IT support tickets."
    >
      <form className="space-y-4" onSubmit={handleSubmit}>
        <div className="space-y-2">
          <Label htmlFor="employee-id">Employee ID</Label>
          <Input
            id="employee-id"
            className="h-10 uppercase placeholder:normal-case"
            type="text"
            placeholder="e.g. WTL-999"
            autoComplete="username"
            autoCapitalize="characters"
            spellCheck={false}
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
            required
            maxLength={50}
            disabled={loading}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="employee-password">Password</Label>
          <Input
            id="employee-password"
            className="h-10"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            maxLength={128}
            disabled={loading}
          />
        </div>

        {error && <ErrorState message={error} />}

        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading ? 'Signing in...' : 'Sign in'}
        </Button>
      </form>
    </LoginShell>
  )
}
