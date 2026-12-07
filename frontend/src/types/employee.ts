// Returned by /api/employee/auth/login and /me. Never contains a password.
export interface EmployeeMe {
  employee_id: string
  full_name: string
  last_login_at: string | null
}
