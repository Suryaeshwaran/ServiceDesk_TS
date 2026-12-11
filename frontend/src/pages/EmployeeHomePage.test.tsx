import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EmployeeContext } from '../employeeContext'
import { renderWithRouter } from '../test/render'
import EmployeeHomePage from './EmployeeHomePage'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const EMPLOYEE = { employee_id: 'WTL-999', full_name: 'Asha Rao', last_login_at: null }

function renderPage() {
  renderWithRouter(
    <EmployeeContext.Provider value={{ employee: EMPLOYEE, sessionExpired: vi.fn() }}>
      <EmployeeHomePage />
    </EmployeeContext.Provider>,
    { route: '/portal' },
  )
}

describe('EmployeeHomePage', () => {
  it('shows the title and who is signed in', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Employee Portal' })).toBeInTheDocument()
    expect(screen.getByText('Signed in as Asha Rao (WTL-999)')).toBeInTheDocument()
  })

  it.each([
    ['Raise a new ticket', '/portal/new'],
    ['My tickets', '/portal/tickets'],
    ['Change my password', '/portal/account/password'],
  ])('links "%s" to %s', (label, href) => {
    renderPage()
    expect(screen.getByRole('link', { name: label })).toHaveAttribute('href', href)
  })

  it('offers exactly three actions', () => {
    renderPage()
    expect(screen.getAllByRole('link')).toHaveLength(3)
  })
})
