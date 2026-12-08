import { LogOut } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { getCurrentEmployee, logoutEmployee } from '../api/employeeAuth'
import { ApiError } from '../api/client'
import { EmployeeContext, type EmployeeOutletContext } from '../employeeContext'
import type { EmployeeMe } from '../types/employee'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import ErrorState from './ErrorState'
import LoadingState from './LoadingState'
import ProductName from './ProductName'
import ThemeToggle from './ThemeToggle'

const NAV_ITEMS = [
  { to: '/portal', label: 'Home', end: true },
  { to: '/portal/new', label: 'New ticket' },
  { to: '/portal/tickets', label: 'My tickets' },
  { to: '/portal/account/password', label: 'Change password' },
]

function navClass({ isActive }: { isActive: boolean }) {
  return cn(
    'rounded-md px-2 py-1.5 text-sm font-medium whitespace-nowrap sm:px-3',
    isActive
      ? 'bg-primary/10 text-foreground'
      : 'text-muted-foreground hover:bg-accent hover:text-foreground',
  )
}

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
      <div className="p-4">
        <ErrorState message={error} />
      </div>
    )
  }
  if (!employee) {
    return (
      <div className="p-4">
        <LoadingState />
      </div>
    )
  }

  const context: EmployeeOutletContext = { employee, sessionExpired }

  return (
    <EmployeeContext.Provider value={context}>
      <div className="flex min-h-svh flex-col">
        <header className="border-b bg-card">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2">
            <ProductName className="text-lg" />

            <div className="ml-auto flex items-center gap-2 lg:order-last">
              <span className="text-sm font-medium whitespace-nowrap" title={employee.full_name}>
                {employee.employee_id}
              </span>
              <ThemeToggle />
              <Button variant="outline" size="sm" onClick={handleLogout} aria-label="Log out">
                <LogOut aria-hidden="true" />
                <span className="hidden sm:inline">Log out</span>
              </Button>
            </div>

            <nav aria-label="Employee" className="flex w-full flex-wrap gap-1 lg:w-auto">
              {NAV_ITEMS.map(({ to, label, end }) => (
                <NavLink key={to} to={to} end={end} className={navClass}>
                  {label}
                </NavLink>
              ))}
            </nav>
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl min-w-0 flex-1 px-4 py-6">
          <Outlet />
        </main>
      </div>
    </EmployeeContext.Provider>
  )
}
