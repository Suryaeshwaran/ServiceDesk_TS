import type { EmployeeIdentity } from './types/employee'

const KEY = 'sd_employee_identity'

export function getEmployeeIdentity(): EmployeeIdentity | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as EmployeeIdentity) : null
  } catch {
    return null
  }
}

export function saveEmployeeIdentity(identity: EmployeeIdentity): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(identity))
  } catch {
    // storage unavailable; the user will simply be asked to identify again
  }
}

export function clearEmployeeIdentity(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // ignore
  }
}
