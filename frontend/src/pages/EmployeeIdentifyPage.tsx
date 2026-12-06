import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError } from '../api/client'
import { correctEmployeeName, identifyEmployee } from '../api/employeePortal'
import { saveEmployeeIdentity } from '../employeeIdentity'
import type { EmployeeIdentifyResult, EmployeeIdentity } from '../types/employee'
import BrandTitle from '../components/BrandTitle'
import './EmployeeIdentifyPage.css'

function normaliseName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toUpperCase()
}

export default function EmployeeIdentifyPage() {
  const navigate = useNavigate()
  const [employeeId, setEmployeeId] = useState('')
  const [fullName, setFullName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<EmployeeIdentifyResult | null>(null)

  const enteredName = normaliseName(fullName)

  function showError(err: unknown) {
    setError(
      err instanceof ApiError
        ? err.message
        : 'Unable to reach the server. Please try again.',
    )
  }

  function proceed(identity: EmployeeIdentity) {
    saveEmployeeIdentity(identity)
    navigate('/portal', { replace: true })
  }

  function backToForm() {
    setError(null)
    setResult(null)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setLoading(true)

    try {
      const data = await identifyEmployee(
        employeeId.trim().toUpperCase(),
        enteredName || null,
      )
      if (data.is_existing && !data.name_mismatch) {
        proceed({ employee_id: data.employee_id, full_name: data.full_name })
      } else {
        setResult(data)
      }
    } catch (err) {
      showError(err)
    } finally {
      setLoading(false)
    }
  }

  async function handleCorrectName() {
    if (!result) return
    setError(null)
    setLoading(true)

    try {
      const updated = await correctEmployeeName(result.employee_id, enteredName)
      proceed({ employee_id: updated.employee_id, full_name: updated.full_name })
    } catch (err) {
      showError(err)
    } finally {
      setLoading(false)
    }
  }

  // New employee: confirm details before they are saved with the first ticket
  if (result && !result.is_existing) {
    return (
      <main className="employee-identify">
        <BrandTitle />
        <div className="employee-identify__card">
          <h1>Confirm your details</h1>
          <p>
            Please check these carefully. They will be saved when you submit
            your first ticket.
          </p>
          <dl className="employee-identify__summary">
            <dt>Employee ID</dt>
            <dd>{result.employee_id}</dd>
            <dt>Full name</dt>
            <dd>{result.full_name}</dd>
          </dl>
          <button
            type="button"
            onClick={() =>
              proceed({
                employee_id: result.employee_id,
                full_name: result.full_name,
              })
            }
          >
            Confirm and continue
          </button>
          <button type="button" onClick={backToForm}>
            Edit
          </button>
        </div>
      </main>
    )
  }

  // Existing employee, different name entered
  if (result) {
    return (
      <main className="employee-identify">
        <BrandTitle />
        <div className="employee-identify__card">
          <h1>Check your details</h1>
          <p className="employee-identify__notice">
            Employee ID <strong>{result.employee_id}</strong> is registered
            under the name <strong>{result.full_name}</strong>, but you entered{' '}
            <strong>{enteredName}</strong>.
          </p>
          <button
            type="button"
            disabled={loading}
            onClick={() =>
              proceed({
                employee_id: result.employee_id,
                full_name: result.full_name,
              })
            }
          >
            Keep {result.full_name}
          </button>
          <button type="button" disabled={loading} onClick={handleCorrectName}>
            {loading ? 'Updating...' : `Update stored name to ${enteredName}`}
          </button>
          <p>Only update the name if the stored one is wrong. Changes are recorded.</p>
          {error && (
            <p className="employee-identify__error" role="alert">
              {error}
            </p>
          )}
          <button type="button" disabled={loading} onClick={backToForm}>
            Go back
          </button>
        </div>
      </main>
    )
  }

  return (
    <main className="employee-identify">
      <BrandTitle />
      <form className="employee-identify__card" onSubmit={handleSubmit}>
        <h1>IT Support</h1>
        <p>Enter your details to raise or view IT support tickets.</p>

        <label htmlFor="employee-id">Employee ID</label>
        <input
          id="employee-id"
          className="employee-identify__caps"
          type="text"
          placeholder="e.g. WTL-999"
          autoComplete="off"
          spellCheck={false}
          value={employeeId}
          onChange={(e) => setEmployeeId(e.target.value)}
          required
          maxLength={50}
          disabled={loading}
        />

        <label htmlFor="employee-name">Full name</label>
        <input
          id="employee-name"
          className="employee-identify__caps"
          type="text"
          autoCapitalize="characters"
          placeholder="Required on first login"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          maxLength={150}
          disabled={loading}
        />

        {error && (
          <p className="employee-identify__error" role="alert">
            {error}
          </p>
        )}

        <button type="submit" disabled={loading}>
          {loading ? 'Checking...' : 'Continue'}
        </button>
      </form>
    </main>
  )
}