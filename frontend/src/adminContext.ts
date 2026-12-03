import { useOutletContext } from 'react-router-dom'
import type { AdminPublic } from './types/admin'

export interface AdminOutletContext {
  admin: AdminPublic
  // Call when an API request returns 401: sends the admin to the login page
  sessionExpired: () => void
}

export function useAdmin(): AdminOutletContext {
  return useOutletContext<AdminOutletContext>()
}
