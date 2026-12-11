// frontend/src/pages/AdminEmployeesPage.test.tsx
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  activateEmployee,
  createEmployee,
  deactivateEmployee,
  getEmployees,
  importEmployees,
  renameEmployee,
  resetEmployeePassword,
} from '../api/adminEmployees'
import { ApiError } from '../api/client'
import { formatDateTime } from '../format'
import type {
  AdminEmployeeItem,
  AdminPublic,
  EmployeeImportResult,
} from '../types/admin'
import AdminEmployeesPage from './AdminEmployeesPage'

vi.mock('../api/adminEmployees', () => ({
  getEmployees: vi.fn(),
  createEmployee: vi.fn(),
  importEmployees: vi.fn(),
  renameEmployee: vi.fn(),
  resetEmployeePassword: vi.fn(),
  deactivateEmployee: vi.fn(),
  activateEmployee: vi.fn(),
}))

const getEmployeesMock = vi.mocked(getEmployees)
const createEmployeeMock = vi.mocked(createEmployee)
const importEmployeesMock = vi.mocked(importEmployees)
const renameEmployeeMock = vi.mocked(renameEmployee)
const resetEmployeePasswordMock = vi.mocked(resetEmployeePassword)
const deactivateEmployeeMock = vi.mocked(deactivateEmployee)
const activateEmployeeMock = vi.mocked(activateEmployee)

// Must keep the same identity between renders: the page uses it in effect dependencies
const sessionExpired = vi.fn()

const admin: AdminPublic = {
  id: 1,
  admin_id: 'ADM001',
  full_name: 'Admin One',
  role_name: 'Admin',
  last_login_at: null,
}

function makeEmployee(overrides: Partial<AdminEmployeeItem> = {}): AdminEmployeeItem {
  return {
    id: 1,
    employee_id: 'EMP001',
    full_name: 'ASHA RAO',
    is_active: true,
    has_password: true,
    last_login_at: '2026-12-01T09:30:00Z',
    password_changed_at: null,
    created_at: '2026-11-01T09:00:00Z',
    ticket_count: 3,
    ...overrides,
  }
}

const emp1 = makeEmployee()
const emp2 = makeEmployee({
  id: 2,
  employee_id: 'EMP002',
  full_name: 'RAVI KUMAR',
  has_password: false,
  last_login_at: null,
  ticket_count: 0,
})
const emp3 = makeEmployee({
  id: 3,
  employee_id: 'EMP003',
  full_name: 'MEERA NAIR',
  is_active: false,
  last_login_at: '2026-11-20T16:45:00Z',
  ticket_count: 5,
})

function Layout() {
  return <Outlet context={{ admin, sessionExpired }} />
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/admin/employees']}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/admin/employees" element={<AdminEmployeesPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

// The page draws both a card list and a table, so most checks are scoped to the table
async function findTable() {
  return within(await screen.findByRole('table'))
}

function rowFor(employeeId: string) {
  const table = within(screen.getByRole('table'))
  return within(table.getByText(employeeId, { selector: 'td' }).closest('tr') as HTMLElement)
}

function tableIds() {
  return within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[0].textContent)
}

type User = ReturnType<typeof userEvent.setup>

async function fillAddForm(
  user: User,
  values: { id?: string; name?: string; password?: string; confirm?: string },
) {
  if (values.id !== undefined) await user.type(screen.getByLabelText('Employee ID'), values.id)
  if (values.name !== undefined) await user.type(screen.getByLabelText('Full name'), values.name)
  if (values.password !== undefined)
    await user.type(screen.getByLabelText('Initial password'), values.password)
  if (values.confirm !== undefined)
    await user.type(screen.getByLabelText('Confirm password'), values.confirm)
}

async function openResetForm(user: User, employeeId: string) {
  await user.click(rowFor(employeeId).getByRole('button', { name: 'Reset password' }))
  const field = within(screen.getByRole('table')).getByLabelText(`New password for ${employeeId}`)
  return within(field.closest('form') as HTMLElement)
}

const csv = () => new File(['EMP100,NEW ONE,password1'], 'employees.csv', { type: 'text/csv' })
const fileInput = () => screen.getByLabelText('Employee CSV file')

function importResult(overrides: Partial<EmployeeImportResult> = {}): EmployeeImportResult {
  return {
    dry_run: true,
    saved: false,
    total_rows: 2,
    valid_rows: 2,
    errors: [],
    ...overrides,
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  getEmployeesMock.mockResolvedValue([emp1, emp2, emp3])
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('AdminEmployeesPage: loading and list', () => {
  it('shows the page title and description', async () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Employees' })).toBeInTheDocument()
    expect(screen.getByText(/Deactivated employees cannot sign in/)).toBeInTheDocument()
    await findTable()
  })

  it('shows a loading state until the employees arrive', async () => {
    const pending = deferred<AdminEmployeeItem[]>()
    getEmployeesMock.mockReturnValue(pending.promise)
    renderPage()

    expect(screen.getByText('Loading employees...')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()

    pending.resolve([emp1])
    await findTable()
    expect(screen.queryByText('Loading employees...')).not.toBeInTheDocument()
  })

  it('loads the full list on first render', async () => {
    renderPage()
    await findTable()
    expect(getEmployeesMock).toHaveBeenCalledTimes(1)
    expect(getEmployeesMock).toHaveBeenCalledWith('')
  })

  it('lists the employees in the table with all columns', async () => {
    renderPage()
    const table = await findTable()

    for (const header of [
      'Employee ID',
      'Name',
      'Status',
      'Password',
      'Last sign-in',
      'Tickets',
      'Actions',
    ]) {
      expect(table.getByRole('columnheader', { name: header })).toBeInTheDocument()
    }

    const first = rowFor('EMP001')
    expect(first.getByText('ASHA RAO')).toBeInTheDocument()
    expect(first.getByText('Active')).toBeInTheDocument()
    expect(first.getByText('Set')).toBeInTheDocument()
    expect(first.getByText(formatDateTime('2026-12-01T09:30:00Z'))).toBeInTheDocument()
    expect(first.getByText('3')).toBeInTheDocument()

    const second = rowFor('EMP002')
    expect(second.getByText('Not set')).toBeInTheDocument()
    expect(second.getByText('Never')).toBeInTheDocument()

    const third = rowFor('EMP003')
    expect(third.getByText('Inactive')).toBeInTheDocument()
    expect(third.getByText('MEERA NAIR')).toBeInTheDocument()
  })

  it('shows the counts, including how many have no password', async () => {
    renderPage()
    await findTable()
    expect(screen.getByText('3 shown, 2 active, 1 without a password.')).toBeInTheDocument()
  })

  it('leaves out the password count when everyone has one', async () => {
    getEmployeesMock.mockResolvedValue([emp1, emp3])
    renderPage()
    await findTable()
    expect(screen.getByText('2 shown, 1 active.')).toBeInTheDocument()
  })

  it('puts active employees first, then orders by Employee ID', async () => {
    getEmployeesMock.mockResolvedValue([
      emp3,
      makeEmployee({ id: 5, employee_id: 'EMP005', full_name: 'LATE ONE' }),
      emp2,
      emp1,
    ])
    renderPage()
    await findTable()
    expect(tableIds()).toEqual(['EMP001', 'EMP002', 'EMP005', 'EMP003'])
  })

  it('also renders the card list used on narrow screens', async () => {
    renderPage()
    await findTable()
    const cards = screen.getAllByRole('listitem')
    expect(cards).toHaveLength(3)
    expect(within(cards[0]).getByText('EMP001')).toBeInTheDocument()
    expect(within(cards[0]).getByText('ASHA RAO')).toBeInTheDocument()
    expect(within(cards[1]).getByText('Not set')).toBeInTheDocument()
  })

  it('shows an empty state when there are no employees', async () => {
    getEmployeesMock.mockResolvedValue([])
    renderPage()
    expect(await screen.findByText('No employees yet.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('shows an error when loading fails', async () => {
    getEmployeesMock.mockRejectedValue(new ApiError(500, 'Request failed'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to load employees. Please try again.',
    )
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('shows an error for a network failure', async () => {
    getEmployeesMock.mockRejectedValue(new TypeError('Failed to fetch'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to load employees. Please try again.',
    )
  })

  it('calls sessionExpired on a 401 and shows no error', async () => {
    getEmployeesMock.mockRejectedValue(new ApiError(401, 'Not authenticated'))
    renderPage()
    await waitFor(() => expect(sessionExpired).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('AdminEmployeesPage: search', () => {
  it('searches on submit, with the text in capitals', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()

    await user.type(screen.getByLabelText('Search by Employee ID or name'), 'asha')
    expect(screen.getByLabelText('Search by Employee ID or name')).toHaveValue('ASHA')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() => expect(getEmployeesMock).toHaveBeenLastCalledWith('q=ASHA'))
  })

  it('searches when Enter is pressed, with the text trimmed', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()

    await user.type(screen.getByLabelText('Search by Employee ID or name'), '  asha  {enter}')

    await waitFor(() => expect(getEmployeesMock).toHaveBeenLastCalledWith('q=ASHA'))
  })

  it('does not search while typing', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()
    getEmployeesMock.mockClear()

    await user.type(screen.getByLabelText('Search by Employee ID or name'), 'asha')

    expect(getEmployeesMock).not.toHaveBeenCalled()
  })

  it('reloads even when the same term is searched again', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()

    await user.type(screen.getByLabelText('Search by Employee ID or name'), 'asha')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    await findTable()
    await user.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() => expect(getEmployeesMock).toHaveBeenCalledTimes(3))
    expect(getEmployeesMock).toHaveBeenLastCalledWith('q=ASHA')
  })

  it('loads the full list when an empty box is submitted', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()

    await user.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() => expect(getEmployeesMock).toHaveBeenCalledTimes(2))
    expect(getEmployeesMock).toHaveBeenLastCalledWith('')
  })

  it('disables the search box and button while loading', async () => {
    const pending = deferred<AdminEmployeeItem[]>()
    getEmployeesMock.mockReturnValue(pending.promise)
    renderPage()

    expect(screen.getByLabelText('Search by Employee ID or name')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled()

    pending.resolve([emp1])
    await findTable()
    expect(screen.getByLabelText('Search by Employee ID or name')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Search' })).toBeEnabled()
  })

  it('says when nothing matches the search', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()
    getEmployeesMock.mockResolvedValue([])

    await user.type(screen.getByLabelText('Search by Employee ID or name'), 'zzz{enter}')

    expect(await screen.findByText('No employees match that search.')).toBeInTheDocument()
  })

  it('shows Clear only after a search, and Clear resets the list and the box', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument()

    await user.type(screen.getByLabelText('Search by Employee ID or name'), 'asha{enter}')
    await findTable()
    await user.click(screen.getByRole('button', { name: 'Clear' }))

    await waitFor(() => expect(getEmployeesMock).toHaveBeenLastCalledWith(''))
    await findTable()
    expect(screen.getByLabelText('Search by Employee ID or name')).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument()
  })
})

describe('AdminEmployeesPage: add an employee', () => {
  it('keeps the button disabled until every field is filled', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()
    const button = screen.getByRole('button', { name: 'Add employee' })
    expect(button).toBeDisabled()

    await fillAddForm(user, { id: 'emp010', name: 'new person', password: 'secret123' })
    expect(button).toBeDisabled()

    await fillAddForm(user, { confirm: 'secret123' })
    expect(button).toBeEnabled()
  })

  it('shows the ID and name in capitals', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()

    await fillAddForm(user, { id: 'emp010', name: 'new person' })

    expect(screen.getByLabelText('Employee ID')).toHaveValue('EMP010')
    expect(screen.getByLabelText('Full name')).toHaveValue('NEW PERSON')
  })

  it('adds the employee, shows a notice, clears the form and keeps the list sorted', async () => {
    const user = userEvent.setup()
    createEmployeeMock.mockResolvedValue(
      makeEmployee({ id: 10, employee_id: 'EMP010', full_name: 'NEW PERSON' }),
    )
    renderPage()
    await findTable()

    await fillAddForm(user, {
      id: '  emp010 ',
      name: ' new person ',
      password: 'secret123',
      confirm: 'secret123',
    })
    await user.click(screen.getByRole('button', { name: 'Add employee' }))

    expect(
      await screen.findByText(
        'NEW PERSON (EMP010) was added. Give the password to the employee privately.',
      ),
    ).toBeInTheDocument()
    expect(createEmployeeMock).toHaveBeenCalledWith('EMP010', 'NEW PERSON', 'secret123')
    expect(tableIds()).toEqual(['EMP001', 'EMP002', 'EMP010', 'EMP003'])

    expect(screen.getByLabelText('Employee ID')).toHaveValue('')
    expect(screen.getByLabelText('Full name')).toHaveValue('')
    expect(screen.getByLabelText('Initial password')).toHaveValue('')
    expect(screen.getByLabelText('Confirm password')).toHaveValue('')
  })

  it('shows Adding... and locks the form while saving', async () => {
    const user = userEvent.setup()
    const pending = deferred<AdminEmployeeItem>()
    createEmployeeMock.mockReturnValue(pending.promise)
    renderPage()
    await findTable()

    await fillAddForm(user, { id: 'emp010', name: 'new person', password: 'secret123', confirm: 'secret123' })
    await user.click(screen.getByRole('button', { name: 'Add employee' }))

    expect(screen.getByRole('button', { name: 'Adding...' })).toBeDisabled()
    expect(screen.getByLabelText('Employee ID')).toBeDisabled()
    expect(screen.getByLabelText('Initial password')).toBeDisabled()

    pending.resolve(makeEmployee({ id: 10, employee_id: 'EMP010', full_name: 'NEW PERSON' }))
    expect(await screen.findByRole('button', { name: 'Add employee' })).toBeInTheDocument()
  })

  it('refuses mismatched passwords without calling the server', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()

    await fillAddForm(user, { id: 'emp010', name: 'new', password: 'secret123', confirm: 'secret124' })
    await user.click(screen.getByRole('button', { name: 'Add employee' }))

    expect(screen.getByRole('alert')).toHaveTextContent('The passwords do not match.')
    expect(createEmployeeMock).not.toHaveBeenCalled()
  })

  it('refuses a password that is too short without calling the server', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()

    await fillAddForm(user, { id: 'emp010', name: 'new', password: 'short', confirm: 'short' })
    await user.click(screen.getByRole('button', { name: 'Add employee' }))

    expect(screen.getByRole('alert')).toHaveTextContent('The password must be 8 to 128 characters.')
    expect(createEmployeeMock).not.toHaveBeenCalled()
  })

  it('shows the message from the server', async () => {
    const user = userEvent.setup()
    createEmployeeMock.mockRejectedValue(new ApiError(409, 'That Employee ID already exists'))
    renderPage()
    await findTable()

    await fillAddForm(user, { id: 'emp001', name: 'dup', password: 'secret123', confirm: 'secret123' })
    await user.click(screen.getByRole('button', { name: 'Add employee' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('That Employee ID already exists')
    expect(screen.getByLabelText('Employee ID')).toHaveValue('EMP001')
  })

  it('shows a friendly message for a generic 422', async () => {
    const user = userEvent.setup()
    createEmployeeMock.mockRejectedValue(new ApiError(422, 'Request failed'))
    renderPage()
    await findTable()

    await fillAddForm(user, { id: 'e', name: 'x', password: 'secret123', confirm: 'secret123' })
    await user.click(screen.getByRole('button', { name: 'Add employee' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Please check the details and try again.',
    )
  })

  it('shows a fallback message for a network failure', async () => {
    const user = userEvent.setup()
    createEmployeeMock.mockRejectedValue(new TypeError('Failed to fetch'))
    renderPage()
    await findTable()

    await fillAddForm(user, { id: 'emp010', name: 'new', password: 'secret123', confirm: 'secret123' })
    await user.click(screen.getByRole('button', { name: 'Add employee' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to add the employee. Please try again.',
    )
  })

  it('calls sessionExpired on a 401 and shows no error', async () => {
    const user = userEvent.setup()
    createEmployeeMock.mockRejectedValue(new ApiError(401, 'Not authenticated'))
    renderPage()
    await findTable()

    await fillAddForm(user, { id: 'emp010', name: 'new', password: 'secret123', confirm: 'secret123' })
    await user.click(screen.getByRole('button', { name: 'Add employee' }))

    await waitFor(() => expect(sessionExpired).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('clears an earlier error when trying again', async () => {
    const user = userEvent.setup()
    createEmployeeMock.mockResolvedValue(
      makeEmployee({ id: 10, employee_id: 'EMP010', full_name: 'NEW' }),
    )
    renderPage()
    await findTable()

    await fillAddForm(user, { id: 'emp010', name: 'new', password: 'secret123', confirm: 'nope' })
    await user.click(screen.getByRole('button', { name: 'Add employee' }))
    expect(screen.getByRole('alert')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Confirm password'))
    await user.type(screen.getByLabelText('Confirm password'), 'secret123')
    await user.click(screen.getByRole('button', { name: 'Add employee' }))

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })
})

describe('AdminEmployeesPage: rename', () => {
  it('opens an edit box with the current name', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()

    await user.click(rowFor('EMP001').getByRole('button', { name: 'Rename' }))

    expect(rowFor('EMP001').getByRole('textbox', { name: 'Full name' })).toHaveValue('ASHA RAO')
    expect(rowFor('EMP001').getByRole('button', { name: 'Save' })).toBeEnabled()
    expect(rowFor('EMP001').getByRole('button', { name: 'Cancel' })).toBeEnabled()
  })

  it('saves the new name (in capitals) and shows it in the list', async () => {
    const user = userEvent.setup()
    renameEmployeeMock.mockResolvedValue({ ...emp1, full_name: 'ASHA R' })
    renderPage()
    await findTable()

    await user.click(rowFor('EMP001').getByRole('button', { name: 'Rename' }))
    const box = rowFor('EMP001').getByRole('textbox', { name: 'Full name' })
    await user.clear(box)
    await user.type(box, ' asha r ')
    await user.click(rowFor('EMP001').getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(rowFor('EMP001').getByText('ASHA R')).toBeInTheDocument())
    expect(renameEmployeeMock).toHaveBeenCalledWith(1, 'ASHA R')
    expect(rowFor('EMP001').queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('does not call the server when the name is unchanged', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()

    await user.click(rowFor('EMP001').getByRole('button', { name: 'Rename' }))
    await user.click(rowFor('EMP001').getByRole('button', { name: 'Save' }))

    expect(renameEmployeeMock).not.toHaveBeenCalled()
    expect(rowFor('EMP001').queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('disables Save when the name is empty', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()

    await user.click(rowFor('EMP001').getByRole('button', { name: 'Rename' }))
    await user.clear(rowFor('EMP001').getByRole('textbox', { name: 'Full name' }))

    expect(rowFor('EMP001').getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('Cancel closes the edit box and keeps the old name', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()

    await user.click(rowFor('EMP001').getByRole('button', { name: 'Rename' }))
    await user.type(rowFor('EMP001').getByRole('textbox', { name: 'Full name' }), 'xyz')
    await user.click(rowFor('EMP001').getByRole('button', { name: 'Cancel' }))

    expect(rowFor('EMP001').queryByRole('textbox')).not.toBeInTheDocument()
    expect(rowFor('EMP001').getByText('ASHA RAO')).toBeInTheDocument()
    expect(renameEmployeeMock).not.toHaveBeenCalled()
  })

  it('shows Saving... and locks the other rows while saving', async () => {
    const user = userEvent.setup()
    const pending = deferred<AdminEmployeeItem>()
    renameEmployeeMock.mockReturnValue(pending.promise)
    renderPage()
    await findTable()

    await user.click(rowFor('EMP001').getByRole('button', { name: 'Rename' }))
    await user.type(rowFor('EMP001').getByRole('textbox', { name: 'Full name' }), 'X')
    await user.click(rowFor('EMP001').getByRole('button', { name: 'Save' }))

    expect(rowFor('EMP001').getByRole('button', { name: 'Saving...' })).toBeDisabled()
    expect(rowFor('EMP002').getByRole('button', { name: 'Rename' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Add employee' })).toBeDisabled()

    pending.resolve({ ...emp1, full_name: 'ASHA RAOX' })
    await waitFor(() => expect(rowFor('EMP002').getByRole('button', { name: 'Rename' })).toBeEnabled())
  })

  it('shows the error and keeps the edit box open when saving fails', async () => {
    const user = userEvent.setup()
    renameEmployeeMock.mockRejectedValue(new ApiError(400, 'Name is not allowed'))
    renderPage()
    await findTable()

    await user.click(rowFor('EMP001').getByRole('button', { name: 'Rename' }))
    await user.type(rowFor('EMP001').getByRole('textbox', { name: 'Full name' }), 'X')
    await user.click(rowFor('EMP001').getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Name is not allowed')
    expect(rowFor('EMP001').getByRole('textbox', { name: 'Full name' })).toBeInTheDocument()
  })

  it('shows a fallback message for a network failure', async () => {
    const user = userEvent.setup()
    renameEmployeeMock.mockRejectedValue(new TypeError('Failed to fetch'))
    renderPage()
    await findTable()

    await user.click(rowFor('EMP001').getByRole('button', { name: 'Rename' }))
    await user.type(rowFor('EMP001').getByRole('textbox', { name: 'Full name' }), 'X')
    await user.click(rowFor('EMP001').getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to save the name. Please try again.',
    )
  })

  it('calls sessionExpired on a 401', async () => {
    const user = userEvent.setup()
    renameEmployeeMock.mockRejectedValue(new ApiError(401, 'Not authenticated'))
    renderPage()
    await findTable()

    await user.click(rowFor('EMP001').getByRole('button', { name: 'Rename' }))
    await user.type(rowFor('EMP001').getByRole('textbox', { name: 'Full name' }), 'X')
    await user.click(rowFor('EMP001').getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(sessionExpired).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('AdminEmployeesPage: activate and deactivate', () => {
  it('offers Deactivate for active employees and Activate for inactive ones', async () => {
    renderPage()
    await findTable()
    expect(rowFor('EMP001').getByRole('button', { name: 'Deactivate' })).toBeInTheDocument()
    expect(rowFor('EMP003').getByRole('button', { name: 'Activate' })).toBeInTheDocument()
  })

  it('asks for confirmation, then deactivates and re-sorts the list', async () => {
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    deactivateEmployeeMock.mockResolvedValue({ ...emp1, is_active: false })
    renderPage()
    await findTable()

    await user.click(rowFor('EMP001').getByRole('button', { name: 'Deactivate' }))

    expect(confirm).toHaveBeenCalledWith(
      'Deactivate ASHA RAO (EMP001)? They will be signed out and cannot sign in until reactivated. Their tickets are kept.',
    )
    await waitFor(() => expect(rowFor('EMP001').getByText('Inactive')).toBeInTheDocument())
    expect(deactivateEmployeeMock).toHaveBeenCalledWith(1)
    expect(tableIds()).toEqual(['EMP002', 'EMP001', 'EMP003'])
    expect(screen.getByText('3 shown, 1 active, 1 without a password.')).toBeInTheDocument()
  })

  it('does nothing when the confirmation is declined', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderPage()
    await findTable()

    await user.click(rowFor('EMP001').getByRole('button', { name: 'Deactivate' }))

    expect(deactivateEmployeeMock).not.toHaveBeenCalled()
    expect(rowFor('EMP001').getByText('Active')).toBeInTheDocument()
  })

  it('activates without asking for confirmation', async () => {
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    activateEmployeeMock.mockResolvedValue({ ...emp3, is_active: true })
    renderPage()
    await findTable()

    await user.click(rowFor('EMP003').getByRole('button', { name: 'Activate' }))

    await waitFor(() => expect(rowFor('EMP003').getByText('Active')).toBeInTheDocument())
    expect(confirm).not.toHaveBeenCalled()
    expect(activateEmployeeMock).toHaveBeenCalledWith(3)
    expect(tableIds()).toEqual(['EMP001', 'EMP002', 'EMP003'])
  })

  it('shows Working... and locks the other buttons while saving', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const pending = deferred<AdminEmployeeItem>()
    deactivateEmployeeMock.mockReturnValue(pending.promise)
    renderPage()
    await findTable()

    await user.click(rowFor('EMP001').getByRole('button', { name: 'Deactivate' }))

    expect(rowFor('EMP001').getByRole('button', { name: 'Working...' })).toBeDisabled()
    expect(rowFor('EMP002').getByRole('button', { name: 'Rename' })).toBeDisabled()

    pending.resolve({ ...emp1, is_active: false })
    await waitFor(() => expect(rowFor('EMP002').getByRole('button', { name: 'Rename' })).toBeEnabled())
  })

  it('shows the server message when it fails', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    deactivateEmployeeMock.mockRejectedValue(new ApiError(409, 'Cannot deactivate this employee'))
    renderPage()
    await findTable()

    await user.click(rowFor('EMP001').getByRole('button', { name: 'Deactivate' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot deactivate this employee')
    expect(rowFor('EMP001').getByText('Active')).toBeInTheDocument()
  })

  it('shows a fallback message for a network failure', async () => {
    const user = userEvent.setup()
    activateEmployeeMock.mockRejectedValue(new TypeError('Failed to fetch'))
    renderPage()
    await findTable()

    await user.click(rowFor('EMP003').getByRole('button', { name: 'Activate' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to change the account. Please try again.',
    )
  })

  it('calls sessionExpired on a 401', async () => {
    const user = userEvent.setup()
    activateEmployeeMock.mockRejectedValue(new ApiError(401, 'Not authenticated'))
    renderPage()
    await findTable()

    await user.click(rowFor('EMP003').getByRole('button', { name: 'Activate' }))

    await waitFor(() => expect(sessionExpired).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('AdminEmployeesPage: reset password', () => {
  it('opens a form for that employee', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()

    const form = await openResetForm(user, 'EMP001')

    expect(form.getByLabelText('Confirm new password')).toBeInTheDocument()
    expect(form.getByRole('button', { name: 'Reset password' })).toBeDisabled()
    expect(form.getByText(/No current password is needed/)).toBeInTheDocument()
  })

  it('enables the button once both fields are filled', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()
    const form = await openResetForm(user, 'EMP001')

    await user.type(form.getByLabelText('New password for EMP001'), 'newpass123')
    expect(form.getByRole('button', { name: 'Reset password' })).toBeDisabled()

    await user.type(form.getByLabelText('Confirm new password'), 'newpass123')
    expect(form.getByRole('button', { name: 'Reset password' })).toBeEnabled()
  })

  it('resets the password, closes the form and shows a notice', async () => {
    const user = userEvent.setup()
    resetEmployeePasswordMock.mockResolvedValue(undefined)
    renderPage()
    await findTable()
    const form = await openResetForm(user, 'EMP001')

    await user.type(form.getByLabelText('New password for EMP001'), 'newpass123')
    await user.type(form.getByLabelText('Confirm new password'), 'newpass123')
    await user.click(form.getByRole('button', { name: 'Reset password' }))

    expect(
      await screen.findByText(
        'Password reset for ASHA RAO. They were signed out everywhere. Give the new password to them privately.',
      ),
    ).toBeInTheDocument()
    expect(resetEmployeePasswordMock).toHaveBeenCalledWith(1, 'newpass123')
    expect(screen.queryByLabelText(/New password for/)).not.toBeInTheDocument()
  })

  it('marks an employee without a password as having one afterwards', async () => {
    const user = userEvent.setup()
    resetEmployeePasswordMock.mockResolvedValue(undefined)
    renderPage()
    await findTable()
    expect(rowFor('EMP002').getByText('Not set')).toBeInTheDocument()
    const form = await openResetForm(user, 'EMP002')

    await user.type(form.getByLabelText('New password for EMP002'), 'newpass123')
    await user.type(form.getByLabelText('Confirm new password'), 'newpass123')
    await user.click(form.getByRole('button', { name: 'Reset password' }))

    await waitFor(() => expect(rowFor('EMP002').getByText('Set')).toBeInTheDocument())
    expect(screen.getByText('3 shown, 2 active.')).toBeInTheDocument()
  })

  it('refuses mismatched passwords without calling the server', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()
    const form = await openResetForm(user, 'EMP001')

    await user.type(form.getByLabelText('New password for EMP001'), 'newpass123')
    await user.type(form.getByLabelText('Confirm new password'), 'newpass124')
    await user.click(form.getByRole('button', { name: 'Reset password' }))

    expect(screen.getByRole('alert')).toHaveTextContent('The passwords do not match.')
    expect(resetEmployeePasswordMock).not.toHaveBeenCalled()
  })

  it('refuses a password that is too short without calling the server', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()
    const form = await openResetForm(user, 'EMP001')

    await user.type(form.getByLabelText('New password for EMP001'), 'short')
    await user.type(form.getByLabelText('Confirm new password'), 'short')
    await user.click(form.getByRole('button', { name: 'Reset password' }))

    expect(screen.getByRole('alert')).toHaveTextContent('The password must be 8 to 128 characters.')
    expect(resetEmployeePasswordMock).not.toHaveBeenCalled()
  })

  it('Cancel closes the form', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()
    const form = await openResetForm(user, 'EMP001')

    await user.click(form.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByLabelText(/New password for/)).not.toBeInTheDocument()
  })

  it('shows Resetting... while saving', async () => {
    const user = userEvent.setup()
    const pending = deferred<void>()
    resetEmployeePasswordMock.mockReturnValue(pending.promise)
    renderPage()
    await findTable()
    const form = await openResetForm(user, 'EMP001')

    await user.type(form.getByLabelText('New password for EMP001'), 'newpass123')
    await user.type(form.getByLabelText('Confirm new password'), 'newpass123')
    await user.click(form.getByRole('button', { name: 'Reset password' }))

    expect(form.getByRole('button', { name: 'Resetting...' })).toBeDisabled()
    expect(form.getByLabelText('New password for EMP001')).toBeDisabled()

    pending.resolve()
    await waitFor(() => expect(screen.queryByLabelText(/New password for/)).not.toBeInTheDocument())
  })

  it('shows the server message and keeps the form open when it fails', async () => {
    const user = userEvent.setup()
    resetEmployeePasswordMock.mockRejectedValue(new ApiError(400, 'Password is too common'))
    renderPage()
    await findTable()
    const form = await openResetForm(user, 'EMP001')

    await user.type(form.getByLabelText('New password for EMP001'), 'password1')
    await user.type(form.getByLabelText('Confirm new password'), 'password1')
    await user.click(form.getByRole('button', { name: 'Reset password' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Password is too common')
    expect(
  within(screen.getByRole('table')).getByLabelText('New password for EMP001'),
).toBeInTheDocument()
  })

  it('shows a fallback message for a network failure', async () => {
    const user = userEvent.setup()
    resetEmployeePasswordMock.mockRejectedValue(new TypeError('Failed to fetch'))
    renderPage()
    await findTable()
    const form = await openResetForm(user, 'EMP001')

    await user.type(form.getByLabelText('New password for EMP001'), 'newpass123')
    await user.type(form.getByLabelText('Confirm new password'), 'newpass123')
    await user.click(form.getByRole('button', { name: 'Reset password' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to reset the password. Please try again.',
    )
  })

  it('calls sessionExpired on a 401', async () => {
    const user = userEvent.setup()
    resetEmployeePasswordMock.mockRejectedValue(new ApiError(401, 'Not authenticated'))
    renderPage()
    await findTable()
    const form = await openResetForm(user, 'EMP001')

    await user.type(form.getByLabelText('New password for EMP001'), 'newpass123')
    await user.type(form.getByLabelText('Confirm new password'), 'newpass123')
    await user.click(form.getByRole('button', { name: 'Reset password' }))

    await waitFor(() => expect(sessionExpired).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('opening Rename closes the reset form', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()
    await openResetForm(user, 'EMP001')

    await user.click(rowFor('EMP002').getByRole('button', { name: 'Rename' }))

    expect(screen.queryByLabelText(/New password for/)).not.toBeInTheDocument()
    expect(rowFor('EMP002').getByRole('textbox', { name: 'Full name' })).toBeInTheDocument()
  })

  it('opening the reset form closes an open Rename box', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()
    await user.click(rowFor('EMP002').getByRole('button', { name: 'Rename' }))

    await openResetForm(user, 'EMP001')

    expect(rowFor('EMP002').queryByRole('textbox', { name: 'Full name' })).not.toBeInTheDocument()
  })
})

describe('AdminEmployeesPage: CSV import', () => {
  it('keeps Check file disabled until a file is chosen', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()
    expect(screen.getByRole('button', { name: 'Check file' })).toBeDisabled()

    await user.upload(fileInput(), csv())

    expect(screen.getByRole('button', { name: 'Check file' })).toBeEnabled()
  })

  it('checks the file without saving it (dry run)', async () => {
    const user = userEvent.setup()
    importEmployeesMock.mockResolvedValue(importResult())
    renderPage()
    await findTable()
    const file = csv()

    await user.upload(fileInput(), file)
    await user.click(screen.getByRole('button', { name: 'Check file' }))

    expect(
      await screen.findByText('The file is valid: 2 new employees, nothing has been saved yet.'),
    ).toBeInTheDocument()
    expect(importEmployeesMock).toHaveBeenCalledTimes(1)
    expect(importEmployeesMock).toHaveBeenCalledWith(file, true)
    expect(screen.getByRole('button', { name: 'Add 2 employees' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
  })

  it('shows Checking... while the file is being checked', async () => {
    const user = userEvent.setup()
    const pending = deferred<EmployeeImportResult>()
    importEmployeesMock.mockReturnValue(pending.promise)
    renderPage()
    await findTable()

    await user.upload(fileInput(), csv())
    await user.click(screen.getByRole('button', { name: 'Check file' }))

    expect(screen.getByRole('button', { name: 'Checking...' })).toBeDisabled()
    expect(fileInput()).toBeDisabled()

    pending.resolve(importResult())
    expect(await screen.findByRole('button', { name: 'Add 2 employees' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check file' })).toBeEnabled()
  })

  it('lists every problem and offers no way to save', async () => {
    const user = userEvent.setup()
    importEmployeesMock.mockResolvedValue(
      importResult({
        valid_rows: 0,
        errors: [
          { row: 2, message: 'Duplicate Employee ID' },
          { row: 5, message: 'Password too short' },
        ],
      }),
    )
    renderPage()
    await findTable()

    await user.upload(fileInput(), csv())
    await user.click(screen.getByRole('button', { name: 'Check file' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '2 problem(s) found. Nothing was added. Fix the rows below and check the file again.',
    )
    expect(screen.getByText('Row 2: Duplicate Employee ID')).toBeInTheDocument()
    expect(screen.getByText('Row 5: Password too short')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Add \d+ employees$/ })).not.toBeInTheDocument()
  })

  it('"Choose another file" clears the result and the file', async () => {
    const user = userEvent.setup()
    importEmployeesMock.mockResolvedValue(
      importResult({ valid_rows: 0, errors: [{ row: 2, message: 'Bad row' }] }),
    )
    renderPage()
    await findTable()

    await user.upload(fileInput(), csv())
    await user.click(screen.getByRole('button', { name: 'Check file' }))
    await user.click(await screen.findByRole('button', { name: 'Choose another file' }))

    expect(screen.queryByText('Row 2: Bad row')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check file' })).toBeDisabled()
  })

  it('Cancel clears a valid result and the file', async () => {
    const user = userEvent.setup()
    importEmployeesMock.mockResolvedValue(importResult())
    renderPage()
    await findTable()

    await user.upload(fileInput(), csv())
    await user.click(screen.getByRole('button', { name: 'Check file' }))
    await user.click(await screen.findByRole('button', { name: 'Cancel' }))

    expect(screen.queryByText(/The file is valid/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check file' })).toBeDisabled()
  })

  it('choosing another file clears the earlier result', async () => {
    const user = userEvent.setup()
    importEmployeesMock.mockResolvedValue(importResult())
    renderPage()
    await findTable()

    await user.upload(fileInput(), csv())
    await user.click(screen.getByRole('button', { name: 'Check file' }))
    await screen.findByText(/The file is valid/)

    await user.upload(fileInput(), new File(['x'], 'other.csv', { type: 'text/csv' }))

    expect(screen.queryByText(/The file is valid/)).not.toBeInTheDocument()
  })

  it('refuses a file larger than 1 MB', async () => {
    const user = userEvent.setup()
    renderPage()
    await findTable()
    const big = new File([new Uint8Array(1024 * 1024 + 1)], 'big.csv', { type: 'text/csv' })

    await user.upload(fileInput(), big)

    expect(screen.getByRole('alert')).toHaveTextContent('The file is larger than 1 MB.')
    expect(screen.getByRole('button', { name: 'Check file' })).toBeDisabled()
    expect(importEmployeesMock).not.toHaveBeenCalled()
  })

  it('saves after a clean check, shows a notice and reloads the full list', async () => {
    const user = userEvent.setup()
    importEmployeesMock.mockImplementation(async (_file, dryRun) =>
      dryRun ? importResult() : importResult({ dry_run: false, saved: true }),
    )
    renderPage()
    await findTable()

    await user.type(screen.getByLabelText('Search by Employee ID or name'), 'asha{enter}')
    await findTable()
    expect(getEmployeesMock).toHaveBeenLastCalledWith('q=ASHA')

    const file = csv()
    await user.upload(fileInput(), file)
    await user.click(screen.getByRole('button', { name: 'Check file' }))
    await user.click(await screen.findByRole('button', { name: 'Add 2 employees' }))

    expect(await screen.findByText('2 employees were added from the file.')).toBeInTheDocument()
    expect(importEmployeesMock).toHaveBeenCalledTimes(2)
    expect(importEmployeesMock).toHaveBeenLastCalledWith(file, false)
    expect(screen.queryByText(/The file is valid/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check file' })).toBeDisabled()

    await waitFor(() => expect(getEmployeesMock).toHaveBeenLastCalledWith(''))
    await findTable()
    expect(screen.getByLabelText('Search by Employee ID or name')).toHaveValue('')
  })

  it('keeps the result and shows an error when saving fails', async () => {
    const user = userEvent.setup()
    importEmployeesMock.mockImplementation(async (_file, dryRun) => {
      if (dryRun) return importResult()
      throw new TypeError('Failed to fetch')
    })
    renderPage()
    await findTable()

    await user.upload(fileInput(), csv())
    await user.click(screen.getByRole('button', { name: 'Check file' }))
    await user.click(await screen.findByRole('button', { name: 'Add 2 employees' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to save the file. Nothing was added. Please check it again.',
    )
    expect(screen.getByRole('button', { name: 'Add 2 employees' })).toBeEnabled()
  })

  it('shows the server message when the check fails', async () => {
    const user = userEvent.setup()
    importEmployeesMock.mockRejectedValue(new ApiError(400, 'The file is not a valid CSV'))
    renderPage()
    await findTable()

    await user.upload(fileInput(), csv())
    await user.click(screen.getByRole('button', { name: 'Check file' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The file is not a valid CSV')
  })

  it('shows a fallback message when the check fails without a server message', async () => {
    const user = userEvent.setup()
    importEmployeesMock.mockRejectedValue(new TypeError('Failed to fetch'))
    renderPage()
    await findTable()

    await user.upload(fileInput(), csv())
    await user.click(screen.getByRole('button', { name: 'Check file' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to check the file. Please try again.',
    )
  })

  it('shows a friendly message for a generic 422 on the check', async () => {
    const user = userEvent.setup()
    importEmployeesMock.mockRejectedValue(new ApiError(422, 'Request failed'))
    renderPage()
    await findTable()

    await user.upload(fileInput(), csv())
    await user.click(screen.getByRole('button', { name: 'Check file' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Please check the details and try again.',
    )
  })

  it('calls sessionExpired on a 401 during the check', async () => {
    const user = userEvent.setup()
    importEmployeesMock.mockRejectedValue(new ApiError(401, 'Not authenticated'))
    renderPage()
    await findTable()

    await user.upload(fileInput(), csv())
    await user.click(screen.getByRole('button', { name: 'Check file' }))

    await waitFor(() => expect(sessionExpired).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
