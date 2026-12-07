import { Link } from 'react-router-dom'
import { useEmployee } from '../employeeContext'

export default function EmployeeHomePage() {
  const { employee } = useEmployee()

  return (
    <div style={{ textAlign: 'left' }}>
      <h1>Employee Portal</h1>
      <p>
        Signed in as {employee.full_name} ({employee.employee_id})
      </p>
      <p>
        <Link to="/portal/new">Raise a new ticket</Link>
      </p>
      <p>
        <Link to="/portal/tickets">My tickets</Link>
      </p>
      <p>
        <Link to="/portal/account/password">Change my password</Link>
      </p>
    </div>
  )
}
