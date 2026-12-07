export interface AdminPublic {
  id: number
  admin_id: string
  full_name: string
  role_name: string
  last_login_at: string | null
}

export interface DashboardSummary {
  total: number
  by_status: Record<string, number>
  active_by_priority: Record<string, number>
  unassigned: number
  assigned_to_me: number
}

export interface AdminTicketSummary {
  ticket_number: string
  subject: string
  category_name: string
  status: string
  priority: string
  requested_priority: string
  employee_id: string
  employee_name: string
  assigned_admin_id: number | null
  assigned_admin_name: string | null
  created_at: string
  updated_at: string
}

export interface AdminTicketPage {
  items: AdminTicketSummary[]
  total: number
  page: number
  page_size: number
}

export interface LookupCategory {
  id: number
  name: string
  is_active: boolean
}

export interface LookupAdmin {
  id: number
  admin_id: string
  full_name: string
  is_active: boolean
}

export interface AdminLookups {
  categories: LookupCategory[]
  admins: LookupAdmin[]
}

export interface AdminHistoryEntry {
  action: string
  field_name: string | null
  old_value: string | null
  new_value: string | null
  actor_type: string
  actor_name: string | null
  created_at: string
}

export interface AdminTicketDetail {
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
  assigned_admin_id: number | null
  assigned_admin_name: string | null
  allowed_next_statuses: string[]
  history: AdminHistoryEntry[]
}

export interface AdminComment {
  id: number
  author_type: string
  author_name: string | null
  comment: string
  created_at: string
}

export interface AdminAttachment {
  id: number
  original_filename: string
  content_type: string | null
  file_size_bytes: number
  uploader_type: string
  uploader_name: string | null
  uploaded_at: string
}

export interface AuditLogEntry {
  id: number
  created_at: string
  action: string
  entity_type: string
  entity_id: string | null
  admin_id: number | null
  actor: string | null
  details: Record<string, unknown> | null
  ip_address: string | null
  user_agent: string | null
}

export interface AuditLogPage {
  items: AuditLogEntry[]
  total: number
  page: number
  page_size: number
}

export interface AuditFilterOptions {
  actions: string[]
  entity_types: string[]
}

export interface CategoryAdminItem {
  id: number
  name: string
  description: string | null
  is_active: boolean
  ticket_count: number
}

export interface AdminAccountItem {
  id: number
  admin_id: string
  full_name: string
  role_name: string
  is_active: boolean
  last_login_at: string | null
  created_at: string
  active_ticket_count: number
}

export interface DailyCount {
  day: string
  created: number
  resolved: number
}

export interface CategoryStat {
  category_id: number
  name: string
  is_active: boolean
  created: number
  active: number
}

export interface WorkloadStat {
  admin_id: number | null
  name: string
  is_active: boolean
  active_tickets: number
}

export interface OldestTicket {
  ticket_number: string
  subject: string
  status: string
  priority: string
  assigned_admin_name: string | null
  created_at: string
}

export interface DashboardStatistics {
  days: number
  start_date: string
  end_date: string
  created_total: number
  resolved_total: number
  avg_resolution_seconds: number | null
  daily: DailyCount[]
  by_category: CategoryStat[]
  workload: WorkloadStat[]
  oldest_active: OldestTicket[]
}

export interface SummaryRow {
  group: string
  name: string
  created: number
  resolved: number
  active_now: number
  avg_resolution_seconds: number | null
}

export interface SummaryReport {
  today: string
  date_from: string
  date_to: string
  days: number
  created_total: number
  resolved_total: number
  avg_resolution_seconds: number | null
  by_category: SummaryRow[]
  by_priority: SummaryRow[]
  by_status: SummaryRow[]
}

export interface WorkloadRow {
  admin_pk: number | null
  admin_id: string | null
  name: string
  is_active: boolean
  active_now: number
  resolved: number
  avg_resolution_seconds: number | null
}

export interface WorkloadReport {
  date_from: string
  date_to: string
  days: number
  rows: WorkloadRow[]
}

export interface TicketExportCount {
  count: number
  limit: number
  date_from: string
  date_to: string
}

export interface AdminEmployeeItem {
  id: number
  employee_id: string
  full_name: string
  is_active: boolean
  has_password: boolean
  last_login_at: string | null
  password_changed_at: string | null
  created_at: string
  ticket_count: number
}

export interface EmployeeImportRowError {
  row: number
  message: string
}

export interface EmployeeImportResult {
  dry_run: boolean
  saved: boolean
  total_rows: number
  valid_rows: number
  errors: EmployeeImportRowError[]
}
