export type Priority = 'Low' | 'Medium' | 'High' | 'Critical'

export const PRIORITIES: Priority[] = ['Low', 'Medium', 'High', 'Critical']

export interface Category {
  id: number
  name: string
  description: string | null
}

export interface TicketCreateInput {
  employee_id: string
  full_name: string
  category_id: number
  subject: string
  description: string
  requested_priority: Priority
}

export interface TicketCreated {
  ticket_number: string
  subject: string
  category_name: string
  requested_priority: string
  priority: string
  status: string
  created_at: string
  employee_id: string
  employee_name: string
}

export interface TicketSummary {
  ticket_number: string
  subject: string
  category_name: string
  status: string
  priority: string
  created_at: string
  updated_at: string
}