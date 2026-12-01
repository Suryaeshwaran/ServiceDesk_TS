export interface EmployeeIdentity {
  employee_id: string
  full_name: string
}

export interface EmployeeIdentifyResult {
  is_existing: boolean
  employee_id: string
  full_name: string
  name_mismatch: boolean
}
