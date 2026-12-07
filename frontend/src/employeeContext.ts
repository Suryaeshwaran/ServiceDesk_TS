import { createContext, useContext } from 'react'
import type { EmployeeMe } from './types/employee'

export interface EmployeeOutletContext {
  employee: EmployeeMe
  // Call when an API request returns 401: sends the employee to the login page
  sessionExpired: () => void
}

export const EmployeeContext = createContext<EmployeeOutletContext | null>(null)

export function useEmployee(): EmployeeOutletContext {
  const context = useContext(EmployeeContext)
  if (!context) {
    throw new Error('useEmployee must be used inside the employee portal layout')
  }
  return context
}
