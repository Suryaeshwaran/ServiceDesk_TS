import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EmployeeContext } from '../employeeContext'
import { jsonResponse, lastCall, mockFetch } from '../test/http'
import { renderWithRouter } from '../test/render'
import NewTicketPage from './NewTicketPage'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const EMPLOYEE = { employee_id: 'WTL-999', full_name: 'Asha Rao', last_login_at: null }
const CATEGORIES = [
  { id: 1, name: 'Hardware', description: null },
  { id: 2, name: 'Email', description: null },
]
const CREATED = {
  ticket_number: 'TKT-2026-000123',
  status: 'Open',
  priority: 'Medium',
}

function renderPage(sessionExpired = vi.fn()) {
  renderWithRouter(
    <EmployeeContext.Provider value={{ employee: EMPLOYEE, sessionExpired }}>
      <NewTicketPage />
    </EmployeeContext.Provider>,
    { route: '/portal/new' },
  )
  return { sessionExpired }
}

// Opens the category dropdown and picks one option by its visible name
async function pickCategory(name: string) {
  await userEvent.click(screen.getByRole('combobox', { name: 'Category' }))
  await userEvent.click(await screen.findByRole('option', { name }))
}

async function fillForm(category = 'Hardware') {
  await pickCategory(category)
  await userEvent.type(screen.getByLabelText('Subject'), '  Printer is jammed  ')
  await userEvent.type(screen.getByLabelText('Description'), 'Paper gets stuck  ')
}

describe('NewTicketPage: loading the categories', () => {
  it('shows a loading state, then the category choices', async () => {
    mockFetch(jsonResponse(CATEGORIES))
    renderPage()
    expect(screen.getByText('Loading categories...')).toBeInTheDocument()
    expect(await screen.findByRole('combobox', { name: 'Category' })).toBeInTheDocument()
  })

  it('shows the employee who is submitting', async () => {
    mockFetch(jsonResponse(CATEGORIES))
    renderPage()
    expect(
      await screen.findByText('Submitting as Asha Rao (WTL-999)'),
    ).toBeInTheDocument()
  })

  it('shows an error when categories cannot be loaded', async () => {
    mockFetch(jsonResponse({ detail: 'Server down' }, 500))
    renderPage()
    expect(
      await screen.findByText('Unable to load categories. Please refresh the page.'),
    ).toBeInTheDocument()
  })

  it('says so when there are no categories, and the submit button stays disabled', async () => {
    mockFetch(jsonResponse([]))
    renderPage()
    expect(
      await screen.findByText('No categories are available. Please contact IT.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Submit ticket' })).toBeDisabled()
  })
})

describe('NewTicketPage: the form', () => {
  it('keeps submit disabled until a category is picked', async () => {
    mockFetch(jsonResponse(CATEGORIES))
    renderPage()
    await screen.findByRole('combobox', { name: 'Category' })
    expect(screen.getByRole('button', { name: 'Submit ticket' })).toBeDisabled()

    await pickCategory('Email')
    expect(screen.getByRole('button', { name: 'Submit ticket' })).toBeEnabled()
  })

  it('defaults the suggested priority to Medium', async () => {
    mockFetch(jsonResponse(CATEGORIES))
    renderPage()
    expect(await screen.findByRole('combobox', { name: 'Suggested priority' })).toHaveTextContent('Medium')
  })
})

describe('NewTicketPage: submitting', () => {
  it('sends the trimmed values and the chosen priority', async () => {
    const fetchMock = mockFetch(
      jsonResponse(CATEGORIES),
      jsonResponse(CREATED, 201),
    )
    renderPage()
    await screen.findByRole('combobox', { name: 'Category' })
    // Email is ID 2, so a hard-coded category_id would be caught
    await fillForm('Email')
    await userEvent.click(screen.getByRole('combobox', { name: 'Suggested priority' }))
    await userEvent.click(await screen.findByRole('option', { name: 'High' }))
    await userEvent.click(screen.getByRole('button', { name: 'Submit ticket' }))

    await screen.findByText('Ticket submitted')
    const call = lastCall(fetchMock, 1)
    expect(call.method).toBe('POST')
    expect(call.url).toBe('/api/employee/tickets')
    expect(call.json).toEqual({
      category_id: 2,
      subject: 'Printer is jammed',
      description: 'Paper gets stuck',
      requested_priority: 'High',
    })
  })

  it('shows the ticket number and status after a successful submit', async () => {
    mockFetch(jsonResponse(CATEGORIES), jsonResponse(CREATED, 201))
    renderPage()
    await screen.findByRole('combobox', { name: 'Category' })
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: 'Submit ticket' }))

    expect(await screen.findByText('TKT-2026-000123')).toBeInTheDocument()
    expect(screen.getByText('Open')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View my tickets' })).toHaveAttribute(
      'href',
      '/portal/tickets',
    )
  })

  it('shows the server message when the ticket is refused', async () => {
    mockFetch(
      jsonResponse(CATEGORIES),
      jsonResponse({ detail: 'That category is no longer available' }, 422),
    )
    renderPage()
    await screen.findByRole('combobox', { name: 'Category' })
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: 'Submit ticket' }))

    expect(await screen.findByText('That category is no longer available')).toBeInTheDocument()
    expect(screen.queryByText('Ticket submitted')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Subject')).toHaveValue('  Printer is jammed  ')
  })

  it('shows a network message when the server cannot be reached', async () => {
    const fetchMock = mockFetch(jsonResponse(CATEGORIES))
    renderPage()
    await screen.findByRole('combobox', { name: 'Category' })
    await fillForm()
    // Queued after the categories have loaded, so only the submit fails
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await userEvent.click(screen.getByRole('button', { name: 'Submit ticket' }))

    expect(
      await screen.findByText('Unable to reach the server. Please try again.'),
    ).toBeInTheDocument()
  })


  it('ends the session when the server says 401', async () => {
    mockFetch(jsonResponse(CATEGORIES), jsonResponse({ detail: 'Not authenticated' }, 401))
    const { sessionExpired } = renderPage()
    await screen.findByRole('combobox', { name: 'Category' })
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: 'Submit ticket' }))

    await waitFor(() => expect(sessionExpired).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('Ticket submitted')).not.toBeInTheDocument()
  })

  it('disables the form while the ticket is being sent', async () => {
    let finish: (r: Response) => void = () => {}
    const fetchMock = mockFetch(jsonResponse(CATEGORIES))
    fetchMock.mockImplementationOnce(async () => jsonResponse(CATEGORIES))
    fetchMock.mockImplementationOnce(
      () => new Promise<Response>((resolve) => { finish = resolve }),
    )
    renderPage()
    await screen.findByRole('combobox', { name: 'Category' })
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: 'Submit ticket' }))

    expect(screen.getByRole('button', { name: 'Submitting...' })).toBeDisabled()
    expect(screen.getByLabelText('Subject')).toBeDisabled()
    finish(jsonResponse(CREATED, 201))
    expect(await screen.findByText('Ticket submitted')).toBeInTheDocument()
  })
})

describe('NewTicketPage: after submitting', () => {
  it('"Submit another ticket" clears the form', async () => {
    mockFetch(jsonResponse(CATEGORIES), jsonResponse(CREATED, 201))
    renderPage()
    await screen.findByRole('combobox', { name: 'Category' })
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: 'Submit ticket' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Submit another ticket' }))

    expect(await screen.findByLabelText('Subject')).toHaveValue('')
    expect(screen.getByLabelText('Description')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Submit ticket' })).toBeDisabled()
  })
})
