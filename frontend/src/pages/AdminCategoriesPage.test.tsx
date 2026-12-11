import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Outlet, Route } from 'react-router-dom'
import type { AdminOutletContext } from '../adminContext'
import { emptyResponse, jsonResponse, lastCall, mockFetch } from '../test/http'
import { renderRoutes } from '../test/render'
import AdminCategoriesPage from './AdminCategoriesPage'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const ACTIVE = { id: 1, name: 'Hardware', description: 'Laptops', is_active: true, ticket_count: 3 }
const INACTIVE = { id: 2, name: 'Old Fax', description: null, is_active: false, ticket_count: 0 }
const LAST_ACTIVE = { id: 3, name: 'Email', description: null, is_active: true, ticket_count: 1 }

// The page reads its context from the router outlet, as AdminLayout provides it
function renderPage(sessionExpired = vi.fn()) {
  const context: AdminOutletContext = {
    admin: { id: 1, admin_id: 'ADMIN1', full_name: 'Test Admin', role_name: 'Administrator', last_login_at: null },
    sessionExpired,
  }
  renderRoutes(
    <Route element={<Outlet context={context} />}>
      <Route path="/admin/categories" element={<AdminCategoriesPage />} />
    </Route>,
    { route: '/admin/categories' },
  )
  return { sessionExpired }
}

// The table is the desktop view; the cards repeat the same data for phones
function table() {
  return screen.getByRole('table')
}

// Finds the table row by its name, whether the name is shown as text or is in an edit box
function rowFor(name: string): HTMLElement {
  const rows = within(table()).getAllByRole('row').slice(1) // skip the header row
  const row = rows.find(
    (r) => r.textContent?.includes(name) || within(r).queryByDisplayValue(name) !== null,
  )
  if (!row) throw new Error(`No table row for ${name}`)
  return row
}

describe('AdminCategoriesPage: loading and errors', () => {
  it('shows a loading state, then the categories', async () => {
    mockFetch(jsonResponse([ACTIVE, INACTIVE]))
    renderPage()
    expect(screen.getByText('Loading categories...')).toBeInTheDocument()
    expect(await screen.findByText('2 categories, 1 active.')).toBeInTheDocument()
  })

  it('says so when there are no categories', async () => {
    mockFetch(jsonResponse([]))
    renderPage()
    expect(await screen.findByText('No categories yet')).toBeInTheDocument()
  })

  it('shows an error when the list cannot be loaded', async () => {
    mockFetch(jsonResponse({ detail: 'Server down' }, 500))
    renderPage()
    expect(
      await screen.findByText('Unable to load categories. Please try again.'),
    ).toBeInTheDocument()
  })

  it('ends the session when the list request says 401', async () => {
    mockFetch(jsonResponse({ detail: 'Not authenticated' }, 401))
    const { sessionExpired } = renderPage()
    await vi.waitFor(() => expect(sessionExpired).toHaveBeenCalledTimes(1))
  })
})

describe('AdminCategoriesPage: the list', () => {
  it('shows active and inactive status with a text label', async () => {
    mockFetch(jsonResponse([ACTIVE, INACTIVE]))
    renderPage()
    await screen.findByRole('table')
    expect(within(rowFor('Hardware')).getByText('Active')).toBeInTheDocument()
    expect(within(rowFor('Old Fax')).getByText('Inactive')).toBeInTheDocument()
  })

  it('shows the ticket count for each category', async () => {
    mockFetch(jsonResponse([ACTIVE]))
    renderPage()
    await screen.findByRole('table')
    expect(within(rowFor('Hardware')).getByText('3')).toBeInTheDocument()
  })

  it('shows a dash when a category has no description', async () => {
    mockFetch(jsonResponse([INACTIVE]))
    renderPage()
    await screen.findByRole('table')
    expect(within(rowFor('Old Fax')).getByText('-')).toBeInTheDocument()
  })
})

describe('AdminCategoriesPage: adding', () => {
  it('keeps "Add category" disabled until a name is typed', async () => {
    mockFetch(jsonResponse([]))
    renderPage()
    await screen.findByText('No categories yet')
    const button = screen.getByRole('button', { name: 'Add category' })
    expect(button).toBeDisabled()
    await userEvent.type(screen.getByLabelText('New category name'), '   ')
    expect(button).toBeDisabled()
    await userEvent.type(screen.getByLabelText('New category name'), 'Telephony')
    expect(button).toBeEnabled()
  })

  it('sends the trimmed name and description, then shows the new row and clears the form', async () => {
    const created = { id: 4, name: 'Telephony', description: 'Desk phones', is_active: true, ticket_count: 0 }
    const fetchMock = mockFetch(jsonResponse([ACTIVE]), jsonResponse(created, 201))
    renderPage()
    await screen.findByRole('table')

    await userEvent.type(screen.getByLabelText('New category name'), '  Telephony  ')
    await userEvent.type(screen.getByLabelText('Description (optional)'), ' Desk phones ')
    await userEvent.click(screen.getByRole('button', { name: 'Add category' }))

    expect(await within(table()).findByText('Telephony')).toBeInTheDocument()
    const call = lastCall(fetchMock, 1)
    expect(call.method).toBe('POST')
    expect(call.url).toBe('/api/admin/categories')
    expect(call.json).toEqual({ name: 'Telephony', description: 'Desk phones' })
    expect(screen.getByLabelText('New category name')).toHaveValue('')
    expect(screen.getByLabelText('Description (optional)')).toHaveValue('')
  })

  it('sends a null description when the field is left empty', async () => {
    const fetchMock = mockFetch(jsonResponse([]), jsonResponse({ ...ACTIVE, id: 5, name: 'Network' }, 201))
    renderPage()
    await screen.findByText('No categories yet')
    await userEvent.type(screen.getByLabelText('New category name'), 'Network')
    await userEvent.click(screen.getByRole('button', { name: 'Add category' }))

    await within(table()).findByText('Network')
    expect(lastCall(fetchMock, 1).json).toEqual({ name: 'Network', description: null })
  })

  it('shows a duplicate-name message from the server and keeps the typed name', async () => {
    mockFetch(jsonResponse([ACTIVE]), jsonResponse({ detail: 'A category with this name already exists' }, 409))
    renderPage()
    await screen.findByRole('table')
    await userEvent.type(screen.getByLabelText('New category name'), 'hardware')
    await userEvent.click(screen.getByRole('button', { name: 'Add category' }))

    expect(await screen.findByText('A category with this name already exists')).toBeInTheDocument()
    expect(screen.getByLabelText('New category name')).toHaveValue('hardware')
  })

  it('uses a friendly message for a generic validation error', async () => {
    mockFetch(jsonResponse([]), jsonResponse({ detail: [{ msg: 'bad' }] }, 422))
    renderPage()
    await screen.findByText('No categories yet')
    await userEvent.type(screen.getByLabelText('New category name'), 'X')
    await userEvent.click(screen.getByRole('button', { name: 'Add category' }))

    expect(
      await screen.findByText('Please check the name and description and try again.'),
    ).toBeInTheDocument()
  })
})

describe('AdminCategoriesPage: editing', () => {
  it('opens the row for editing with the current values', async () => {
    mockFetch(jsonResponse([ACTIVE]))
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('Hardware')).getByRole('button', { name: 'Edit' }))

    expect(within(rowFor('Hardware')).getByLabelText('Category name')).toHaveValue('Hardware')
    expect(within(rowFor('Hardware')).getByLabelText('Category description')).toHaveValue('Laptops')
  })

  it('sends only the changed name', async () => {
    const fetchMock = mockFetch(
      jsonResponse([ACTIVE]),
      jsonResponse({ ...ACTIVE, name: 'Hardware Devices' }),
    )
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('Hardware')).getByRole('button', { name: 'Edit' }))
    const nameInput = within(rowFor('Hardware')).getByLabelText('Category name')
    await userEvent.clear(nameInput)
    await userEvent.type(nameInput, 'Hardware Devices')
    await userEvent.click(within(rowFor('Hardware Devices')).getByRole('button', { name: 'Save' }))

    expect(await within(table()).findByText('Hardware Devices')).toBeInTheDocument()
    const call = lastCall(fetchMock, 1)
    expect(call.method).toBe('PATCH')
    expect(call.url).toBe('/api/admin/categories/1')
    expect(call.json).toEqual({ name: 'Hardware Devices' })
  })

  it('sends a null description when the description is cleared', async () => {
    const fetchMock = mockFetch(jsonResponse([ACTIVE]), jsonResponse({ ...ACTIVE, description: null }))
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('Hardware')).getByRole('button', { name: 'Edit' }))
    await userEvent.clear(within(rowFor('Hardware')).getByLabelText('Category description'))
    await userEvent.click(within(rowFor('Hardware')).getByRole('button', { name: 'Save' }))

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(lastCall(fetchMock, 1).json).toEqual({ description: null })
  })

  it('sends nothing when nothing changed, and just closes the row', async () => {
    const fetchMock = mockFetch(jsonResponse([ACTIVE]))
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('Hardware')).getByRole('button', { name: 'Edit' }))
    await userEvent.click(within(rowFor('Hardware')).getByRole('button', { name: 'Save' }))

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(within(rowFor('Hardware')).queryByLabelText('Category name')).not.toBeInTheDocument()
  })

  it('Cancel leaves the row unchanged and sends nothing', async () => {
    const fetchMock = mockFetch(jsonResponse([ACTIVE]))
    renderPage()
    await screen.findByRole('table')
    const row = rowFor('Hardware') // keep the row: its text changes while editing
    await userEvent.click(within(row).getByRole('button', { name: 'Edit' }))
    await userEvent.type(within(row).getByLabelText('Category name'), 'XYZ')
    await userEvent.click(within(row).getByRole('button', { name: 'Cancel' }))

    expect(within(row).getByText('Hardware')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('keeps Save disabled when the name is blanked', async () => {
    mockFetch(jsonResponse([ACTIVE]))
    renderPage()
    await screen.findByRole('table')
    const row = rowFor('Hardware') // keep the row: its text changes while editing
    await userEvent.click(within(row).getByRole('button', { name: 'Edit' }))
    await userEvent.clear(within(row).getByLabelText('Category name'))
    expect(within(row).getByRole('button', { name: 'Save' })).toBeDisabled()
  })
})

describe('AdminCategoriesPage: deactivate and reactivate', () => {
  it('does nothing when the confirmation is cancelled', async () => {
    const fetchMock = mockFetch(jsonResponse([ACTIVE]))
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('Hardware')).getByRole('button', { name: 'Deactivate' }))

    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Deactivate "Hardware"'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('deactivates after confirmation and shows the category as Inactive', async () => {
    const fetchMock = mockFetch(
      jsonResponse([ACTIVE, LAST_ACTIVE]),
      jsonResponse({ ...ACTIVE, is_active: false }),
    )
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('Hardware')).getByRole('button', { name: 'Deactivate' }))

    expect(await within(rowFor('Hardware')).findByText('Inactive')).toBeInTheDocument()
    expect(lastCall(fetchMock, 1).url).toBe('/api/admin/categories/1/deactivate')
    expect(lastCall(fetchMock, 1).method).toBe('POST')
  })

  it('reactivates without asking for confirmation', async () => {
    const fetchMock = mockFetch(
      jsonResponse([INACTIVE]),
      jsonResponse({ ...INACTIVE, is_active: true }),
    )
    const confirm = vi.spyOn(window, 'confirm')
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('Old Fax')).getByRole('button', { name: 'Reactivate' }))

    expect(await within(rowFor('Old Fax')).findByText('Active')).toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
    expect(lastCall(fetchMock, 1).url).toBe('/api/admin/categories/2/reactivate')
  })

  it('shows the server message when the last active category cannot be deactivated', async () => {
    mockFetch(
      jsonResponse([LAST_ACTIVE]),
      jsonResponse({ detail: 'At least one category must stay active' }, 409),
    )
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderPage()
    await screen.findByRole('table')
    await userEvent.click(within(rowFor('Email')).getByRole('button', { name: 'Deactivate' }))

    expect(await screen.findByText('At least one category must stay active')).toBeInTheDocument()
    expect(within(rowFor('Email')).getByText('Active')).toBeInTheDocument()
  })
})
