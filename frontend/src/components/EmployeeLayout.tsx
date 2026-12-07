import { useCallback, useEffect, useState } from 'react'
import { Link, Outlet, useNavigate } from 'react-router-dom'
import { getCurrentEmployee, logoutEmployee } from '../api/employeeAuth'
import { ApiError } from '../api/client'
import { EmployeeContext, type EmployeeOutletContext } from '../employeeContext'
import type { EmployeeMe } from '../types/employee'
import './EmployeeLayout.css'

// Loads the employee session once. Anything under this layout needs a logged-in
// employee; without one the browser goes back to the login page.
export default function EmployeeLayout() {
  const navigate = useNavigate()
  const [employee, setEmployee] = useState<EmployeeMe | null>(null)
  const [error, setError] = useState<string | null>(null)

  const sessionExpired = useCallback(() => {
    navigate('/', { replace: true })
  }, [navigate])

  useEffect(() => {
    let cancelled = false

    getCurrentEmployee()
      .then((data) => {
        if (!cancelled) setEmployee(data)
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
      await logoutEmployee()
    } catch {
      // Even if the request fails, send the user back to the login page
    }
    sessionExpired()
  }

  if (error) {
    return (
      <p className="employee-layout__error" role="alert">
        {error}
      </p>
    )
  }
  if (!employee) {
    return <p className="employee-layout__loading">Loading...</p>
  }

  const context: EmployeeOutletContext = { employee, sessionExpired }

  return (
    <EmployeeContext.Provider value={context}>
      <div className="employee-layout">
        <header className="employee-layout__header">
          <strong className="employee-layout__brand">IT Support</strong>
          <nav className="employee-layout__nav">
            <Link to="/portal">Home</Link>
            <Link to="/portal/tickets">My tickets</Link>
            <Link to="/portal/new">Raise a ticket</Link>
          </nav>
          <div className="employee-layout__user">
            <span>
              {employee.full_name} ({employee.employee_id})
            </span>
            <Link to="/portal/account/password">Change password</Link>
            <button type="button" onClick={handleLogout}>
              Log out
            </button>
          </div>
        </header>
        <main className="employee-layout__main">
          <Outlet />
        </main>
      </div>
    </EmployeeContext.Provider>
  )
}
