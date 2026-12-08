import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError, login } from '../api/adminAuth'
import BrandLogo from '../components/BrandLogo'
import ProductName from '../components/ProductName'
import ThemeToggle from '../components/ThemeToggle'
import './AdminLoginPage.css'

export default function AdminLoginPage() {
  const navigate = useNavigate()
  const [adminId, setAdminId] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setLoading(true)

    try {
      await login(adminId.trim(), password)
      navigate('/admin/dashboard', { replace: true })
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message)
      } else {
        setError('Unable to reach the server. Please try again.')
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="admin-login">
      <ThemeToggle className="fixed top-4 right-4" />
      <BrandLogo className="mb-4 w-56" />
      <ProductName icon={false} className="mb-8 text-3xl font-bold" />
      <form className="admin-login__card" onSubmit={handleSubmit}>
        <h1>Administrator Login</h1>

        <label htmlFor="admin-id">Administrator ID</label>
        <input
          id="admin-id"
          type="text"
          autoComplete="username"
          value={adminId}
          onChange={(e) => setAdminId(e.target.value)}
          required
          disabled={loading}
        />

        <label htmlFor="admin-password">Password</label>
        <input
          id="admin-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          disabled={loading}
        />

        {error && (
          <p className="admin-login__error" role="alert">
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