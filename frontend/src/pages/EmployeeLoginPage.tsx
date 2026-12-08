import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError } from '../api/client'
import { loginEmployee } from '../api/employeeAuth'
import BrandLogo from '../components/BrandLogo'
import ProductName from '../components/ProductName'
import ThemeToggle from '../components/ThemeToggle'
import './EmployeeIdentifyPage.css'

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
    <main className="employee-identify">
      <ThemeToggle className="fixed top-4 right-4" />
      <BrandLogo className="mb-4 w-56" />
      <ProductName icon={false} className="mb-8 text-3xl font-bold" />
      <form className="employee-identify__card" onSubmit={handleSubmit}>
        <h1>IT Support</h1>
        <p>Sign in to raise or view IT support tickets.</p>

        <label htmlFor="employee-id">Employee ID</label>
        <input
          id="employee-id"
          className="employee-identify__caps"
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

        <label htmlFor="employee-password">Password</label>
        <input
          id="employee-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          maxLength={128}
          disabled={loading}
        />

        {error && (
          <p className="employee-identify__error" role="alert">
            {error}
          </p>
        )}

        <button type="submit" disabled={loading}>
          {loading ? 'Signing in...' : 'Sign in'}
        </button>
      </form>
    </main>
  )
}
