import { Navigate, useNavigate, Link } from 'react-router-dom'
import { clearEmployeeIdentity, getEmployeeIdentity } from '../employeeIdentity'

export default function EmployeeHomePage() {
  const navigate = useNavigate()
  const identity = getEmployeeIdentity()

  if (!identity) {
    return <Navigate to="/" replace />
  }

  function handleSwitch() {
    clearEmployeeIdentity()
    navigate('/', { replace: true })
  }

  return (
    <main style={{ padding: 24, textAlign: 'left' }}>
      <h1>Employee Portal</h1>
      <p>
        Continuing as {identity.full_name} ({identity.employee_id})
      </p>
      <p>
        <Link to="/portal/new">Raise a new ticket</Link>
      </p>
      <p>
        <Link to="/portal/tickets">My tickets</Link>
      </p>
      <button type="button" onClick={handleSwitch}>
        Not you? Switch employee
      </button>
    </main>
  )
}