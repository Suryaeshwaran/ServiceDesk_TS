import { ChevronRight, KeyRound, PlusCircle, Tickets } from 'lucide-react'
import { Link } from 'react-router-dom'
import PageHeader from '@/components/PageHeader'
import { useEmployee } from '../employeeContext'

const ACTIONS = [
  { to: '/portal/new', label: 'Raise a new ticket', icon: PlusCircle },
  { to: '/portal/tickets', label: 'My tickets', icon: Tickets },
  { to: '/portal/account/password', label: 'Change my password', icon: KeyRound },
]

export default function EmployeeHomePage() {
  const { employee } = useEmployee()

  return (
    <div className="text-left">
      <PageHeader
        title="Employee Portal"
        description={`Signed in as ${employee.full_name} (${employee.employee_id})`}
      />
      <ul className="grid gap-3 sm:grid-cols-3">
        {ACTIONS.map(({ to, label, icon: Icon }) => (
          <li key={to}>
            <Link
              to={to}
              className="flex h-full items-center gap-3 rounded-xl border bg-card p-4 font-medium shadow-sm hover:border-primary hover:bg-accent sm:flex-col sm:items-start"
            >
              <Icon aria-hidden="true" className="size-6 shrink-0 text-primary" />
              <span className="flex-1">{label}</span>
              <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground sm:hidden" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
