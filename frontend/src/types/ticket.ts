export type Priority = 'Low' | 'Medium' | 'High' | 'Critical'

export const PRIORITIES: Priority[] = ['Low', 'Medium', 'High', 'Critical']

export interface Category {
  id: number
  name: string
  description: string | null
}

export interface TicketCreateInput {
  // The employee comes from the session; only ticket fields are sent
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

export interface TicketHistoryEntry {
  action: string
  field_name: string | null
  old_value: string | null
  new_value: string | null
  actor_type: string
  created_at: string
}

export interface TicketDetail {
  ticket_number: string
  subject: string
  description: string
  category_name: string
  requested_priority: string
  priority: string
  status: string
  resolution_notes: string | null
  due_at: string | null
  created_at: string
  updated_at: string
  resolved_at: string | null
  closed_at: string | null
  employee_id: string
  employee_name: string
  history: TicketHistoryEntry[]
}

export interface TicketComment {
  id: number
  author_type: string
  comment: string
  created_at: string
}

export interface Attachment {
  id: number
  original_filename: string
  content_type: string | null
  file_size_bytes: number
  uploader_type: string
  uploaded_at: string
}