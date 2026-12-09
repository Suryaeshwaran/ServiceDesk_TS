import {
  ChartColumn,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  ShieldCheck,
  Tags,
  Ticket,
  Users,
} from 'lucide-react'
import { Suspense, useCallback, useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import type { AdminOutletContext } from '../adminContext'
import { ApiError, getCurrentAdmin, logout } from '../api/adminAuth'
import type { AdminPublic } from '../types/admin'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import ErrorState from './ErrorState'
import LoadingState from './LoadingState'
import ProductName from './ProductName'
import ThemeToggle from './ThemeToggle'

const NAV_ITEMS = [
  { to: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/admin/tickets', label: 'Tickets', icon: Ticket },
  { to: '/admin/reports', label: 'Reports', icon: ChartColumn },
  { to: '/admin/categories', label: 'Categories', icon: Tags },
  { to: '/admin/admins', label: 'Admins', icon: ShieldCheck },
  { to: '/admin/employees', label: 'Employees', icon: Users },
  { to: '/admin/audit', label: 'Audit Logs', icon: ScrollText },
]

function navClass({ isActive }: { isActive: boolean }) {
  return cn(
    'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium',
    isActive
      ? 'bg-primary/10 text-foreground [&>svg]:text-primary'
      : 'text-muted-foreground hover:bg-accent hover:text-foreground',
  )
}

function AdminNav({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Admin" className="flex flex-col gap-1">
      {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} className={navClass} onClick={onNavigate}>
          <Icon aria-hidden="true" className="size-4" />
          {label}
        </NavLink>
      ))}
    </nav>
  )
}

export default function AdminLayout() {
  const navigate = useNavigate()
  const [admin, setAdmin] = useState<AdminPublic | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)

  const sessionExpired = useCallback(() => {
    navigate('/admin', { replace: true })
  }, [navigate])

  useEffect(() => {
    let cancelled = false

    getCurrentAdmin()
      .then((data) => {
        if (!cancelled) setAdmin(data)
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
      await logout()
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
  if (!admin) {
    return (
      <div className="p-4">
        <LoadingState />
      </div>
    )
  }

  const context: AdminOutletContext = { admin, sessionExpired }
  const adminName = `${admin.full_name} (${admin.admin_id})`

  return (
    <div className="flex min-h-svh text-left">
      <aside className="sticky top-0 hidden h-svh w-60 shrink-0 flex-col gap-6 overflow-y-auto border-r bg-card p-4 lg:flex">
        <ProductName className="px-3 text-lg" />
        <AdminNav />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b px-4 py-2">
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu">
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64 overflow-y-auto" aria-describedby={undefined}>
              <SheetHeader>
                <SheetTitle>
                  <ProductName />
                </SheetTitle>
              </SheetHeader>
              <div className="px-3">
                <AdminNav onNavigate={() => setMenuOpen(false)} />
              </div>
              <div className="mt-auto border-t p-3">
                <p className="px-3 pb-2 text-sm break-words">{adminName}</p>
                <NavLink
                  to="/admin/account/password"
                  className={navClass}
                  onClick={() => setMenuOpen(false)}
                >
                  <KeyRound aria-hidden="true" className="size-4" />
                  Change password
                </NavLink>
              </div>
            </SheetContent>
          </Sheet>

          <ProductName className="lg:hidden" />

          <div className="ml-auto flex min-w-0 items-center gap-2">
            <span className="hidden truncate text-sm md:inline">{adminName}</span>
            <Button variant="ghost" size="sm" className="hidden lg:inline-flex" asChild>
              <NavLink to="/admin/account/password">Change password</NavLink>
            </Button>
            <ThemeToggle />
            <Button variant="outline" size="sm" onClick={handleLogout} aria-label="Log out">
              <LogOut aria-hidden="true" />
              <span className="hidden sm:inline">Log out</span>
            </Button>
          </div>
        </header>

        <main data-shell="admin" className="min-w-0 flex-1 px-4 py-6">
          <Suspense fallback={<LoadingState rows={5} />}>
            <Outlet context={context} />
          </Suspense>
        </main>
      </div>
    </div>
  )
}
