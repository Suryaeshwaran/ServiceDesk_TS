import { Fragment, useEffect, useState, type FormEvent } from 'react'
import { useAdmin } from '../adminContext'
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
import type { AdminEmployeeItem, EmployeeImportResult } from '../types/admin'
import './AdminAccountsPage.css'
import './AdminEmployeesPage.css'

// Convenience checks only; the server enforces the real rules
const MIN_PASSWORD = 8
const MAX_PASSWORD = 128
const MAX_IMPORT_BYTES = 1024 * 1024

function describe(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    // Generic validation errors carry no readable message
    if (err.status === 422 && err.message === 'Request failed') {
      return 'Please check the details and try again.'
    }
    return err.message
  }
  return fallback
}

// Active first, then by Employee ID (the server returns the same order)
function sortEmployees(list: AdminEmployeeItem[]): AdminEmployeeItem[] {
  return [...list].sort(
    (a, b) =>
      Number(b.is_active) - Number(a.is_active) ||
      a.employee_id.localeCompare(b.employee_id) ||
      a.id - b.id,
  )
}

export default function AdminEmployeesPage() {
  const { sessionExpired } = useAdmin()

  const [employees, setEmployees] = useState<AdminEmployeeItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  // Bumped on every search or refresh, so the list reloads even when the term is unchanged
  const [reloadKey, setReloadKey] = useState(0)

  const [newId, setNewId] = useState('')
  const [newName, setNewName] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [newConfirm, setNewConfirm] = useState('')
  const [adding, setAdding] = useState(false)

  const [importFile, setImportFile] = useState<File | null>(null)
  const [importPreview, setImportPreview] = useState<EmployeeImportResult | null>(null)
  const [importing, setImporting] = useState(false)
  const [importInputKey, setImportInputKey] = useState(0)

  const [editingId, setEditingId] = useState<number | null>(null)
  const [editName, setEditName] = useState('')

  const [resetId, setResetId] = useState<number | null>(null)
  const [resetPassword, setResetPassword] = useState('')
  const [resetConfirm, setResetConfirm] = useState('')

  const [busyId, setBusyId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const busy = adding || importing || busyId !== null

  useEffect(() => {
    let cancelled = false

    getEmployees(appliedSearch ? new URLSearchParams({ q: appliedSearch }).toString() : '')
      .then((data) => {
        if (!cancelled) setEmployees(sortEmployees(data))
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          sessionExpired()
          return
        }
        setLoadError('Unable to load employees. Please try again.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [appliedSearch, reloadKey, sessionExpired])

  function handleError(err: unknown, fallback: string) {
    if (err instanceof ApiError && err.status === 401) {
      sessionExpired()
      return
    }
    setActionError(describe(err, fallback))
  }

  function clearMessages() {
    setActionError(null)
    setNotice(null)
  }

  function replaceItem(updated: AdminEmployeeItem) {
    setEmployees((current) =>
      sortEmployees(current.map((e) => (e.id === updated.id ? updated : e))),
    )
  }

  // Loading is set here, not inside the effect, so the effect only fetches
  function runSearch(term: string) {
    setLoading(true)
    setAppliedSearch(term)
    setReloadKey((k) => k + 1)
  }

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    runSearch(search.trim())
  }

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    clearMessages()

    if (newPassword !== newConfirm) {
      setActionError('The passwords do not match.')
      return
    }
    if (newPassword.length < MIN_PASSWORD || newPassword.length > MAX_PASSWORD) {
      setActionError(`The password must be ${MIN_PASSWORD} to ${MAX_PASSWORD} characters.`)
      return
    }

    setAdding(true)
    try {
      const created = await createEmployee(newId.trim(), newName.trim(), newPassword)
      setEmployees((current) => sortEmployees([...current, created]))
      setNotice(
        `${created.full_name} (${created.employee_id}) was added. Give the password to the employee privately.`,
      )
      setNewId('')
      setNewName('')
      setNewPassword('')
      setNewConfirm('')
    } catch (err) {
      handleError(err, 'Unable to add the employee. Please try again.')
    } finally {
      setAdding(false)
    }
  }

  // Step 1: check the file without saving anything
  async function handleCheckImport() {
    if (!importFile) return
    clearMessages()
    setImportPreview(null)
    setImporting(true)
    try {
      setImportPreview(await importEmployees(importFile, true))
    } catch (err) {
      handleError(err, 'Unable to check the file. Please try again.')
    } finally {
      setImporting(false)
    }
  }

  // Step 2: save, only after a clean check
  async function handleSaveImport() {
    if (!importFile || !importPreview || importPreview.errors.length > 0) return
    clearMessages()
    setImporting(true)
    try {
      const result = await importEmployees(importFile, false)
      setNotice(`${result.valid_rows} employees were added from the file.`)
      setImportPreview(null)
      setImportFile(null)
      setImportInputKey((k) => k + 1)
      setSearch('')
      runSearch('')
    } catch (err) {
      handleError(err, 'Unable to save the file. Nothing was added. Please check it again.')
    } finally {
      setImporting(false)
    }
  }

  function handleImportFileChange(selected: File | null) {
    clearMessages()
    setImportPreview(null)
    if (selected && selected.size > MAX_IMPORT_BYTES) {
      setActionError('The file is larger than 1 MB.')
      setImportFile(null)
      setImportInputKey((k) => k + 1)
      return
    }
    setImportFile(selected)
  }

  function cancelImport() {
    setImportPreview(null)
    setImportFile(null)
    setImportInputKey((k) => k + 1)
  }

  function startEdit(target: AdminEmployeeItem) {
    clearMessages()
    setResetId(null)
    setEditingId(target.id)
    setEditName(target.full_name)
  }

  async function handleSaveName(target: AdminEmployeeItem) {
    const name = editName.trim()
    if (name === target.full_name) {
      setEditingId(null)
      return
    }

    clearMessages()
    setBusyId(target.id)
    try {
      replaceItem(await renameEmployee(target.id, name))
      setEditingId(null)
    } catch (err) {
      handleError(err, 'Unable to save the name. Please try again.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleToggle(target: AdminEmployeeItem) {
    if (target.is_active) {
      if (
        !window.confirm(
          `Deactivate ${target.full_name} (${target.employee_id})? They will be signed out and cannot sign in until reactivated. Their tickets are kept.`,
        )
      ) {
        return
      }
    }

    clearMessages()
    setBusyId(target.id)
    try {
      replaceItem(
        target.is_active
          ? await deactivateEmployee(target.id)
          : await activateEmployee(target.id),
      )
    } catch (err) {
      handleError(err, 'Unable to change the account. Please try again.')
    } finally {
      setBusyId(null)
    }
  }

  function startReset(target: AdminEmployeeItem) {
    clearMessages()
    setEditingId(null)
    setResetId(target.id)
    setResetPassword('')
    setResetConfirm('')
  }

  async function handleReset(target: AdminEmployeeItem) {
    clearMessages()

    if (resetPassword !== resetConfirm) {
      setActionError('The passwords do not match.')
      return
    }
    if (resetPassword.length < MIN_PASSWORD || resetPassword.length > MAX_PASSWORD) {
      setActionError(`The password must be ${MIN_PASSWORD} to ${MAX_PASSWORD} characters.`)
      return
    }

    setBusyId(target.id)
    try {
      await resetEmployeePassword(target.id, resetPassword)
      setResetId(null)
      setResetPassword('')
      setResetConfirm('')
      setNotice(
        `Password reset for ${target.full_name}. They were signed out everywhere. Give the new password to them privately.`,
      )
      replaceItem({ ...target, has_password: true })
    } catch (err) {
      handleError(err, 'Unable to reset the password. Please try again.')
    } finally {
      setBusyId(null)
    }
  }

  let body
  if (loading) {
    body = <p>Loading employees...</p>
  } else if (loadError) {
    body = (
      <p className="admin-accounts__error" role="alert">
        {loadError}
      </p>
    )
  } else if (employees.length === 0) {
    body = (
      <p className="admin-accounts__hint">
        {appliedSearch ? 'No employees match that search.' : 'No employees yet.'}
      </p>
    )
  } else {
    const activeCount = employees.filter((e) => e.is_active).length
    const withoutPassword = employees.filter((e) => !e.has_password).length

    body = (
      <>
        <p className="admin-accounts__hint">
          {employees.length} shown, {activeCount} active
          {withoutPassword > 0 ? `, ${withoutPassword} without a password` : ''}.
        </p>

        <div className="admin-accounts__table-wrap">
          <table className="admin-accounts__table">
            <thead>
              <tr>
                <th>Employee ID</th>
                <th>Name</th>
                <th>Status</th>
                <th>Password</th>
                <th>Last sign-in</th>
                <th>Tickets</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((e) => {
                const editing = editingId === e.id
                const resetting = resetId === e.id
                const rowBusy = busyId === e.id

                return (
                  <Fragment key={e.id}>
                    <tr className={e.is_active ? '' : 'admin-accounts__row--inactive'}>
                      <td>{e.employee_id}</td>
                      <td>
                        {editing ? (
                          <input
                            aria-label="Full name"
                            value={editName}
                            maxLength={150}
                            autoCapitalize="characters"
                            onChange={(ev) => setEditName(ev.target.value.toUpperCase())}
                            disabled={rowBusy}
                          />
                        ) : (
                          e.full_name
                        )}
                      </td>
                      <td>{e.is_active ? 'Active' : 'Inactive'}</td>
                      <td>{e.has_password ? 'Set' : 'Not set'}</td>
                      <td>{e.last_login_at ? formatDateTime(e.last_login_at) : 'Never'}</td>
                      <td>{e.ticket_count}</td>
                      <td>
                        <div className="admin-accounts__actions">
                          {editing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleSaveName(e)}
                                disabled={rowBusy || editName.trim() === ''}
                              >
                                {rowBusy ? 'Saving...' : 'Save'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                disabled={rowBusy}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button type="button" onClick={() => startEdit(e)} disabled={busy}>
                                Rename
                              </button>
                              <button
                                type="button"
                                onClick={() => startReset(e)}
                                disabled={busy}
                              >
                                Reset password
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggle(e)}
                                disabled={busy}
                              >
                                {rowBusy
                                  ? 'Working...'
                                  : e.is_active
                                    ? 'Deactivate'
                                    : 'Activate'}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>

                    {resetting && (
                      <tr>
                        <td colSpan={7}>
                          <form
                            className="admin-accounts__reset"
                            onSubmit={(ev) => {
                              ev.preventDefault()
                              void handleReset(e)
                            }}
                          >
                            <label className="admin-accounts__field">
                              <span>New password for {e.employee_id}</span>
                              <input
                                type="password"
                                autoComplete="new-password"
                                value={resetPassword}
                                maxLength={128}
                                onChange={(ev) => setResetPassword(ev.target.value)}
                                disabled={rowBusy}
                              />
                            </label>
                            <label className="admin-accounts__field">
                              <span>Confirm new password</span>
                              <input
                                type="password"
                                autoComplete="new-password"
                                value={resetConfirm}
                                maxLength={128}
                                onChange={(ev) => setResetConfirm(ev.target.value)}
                                disabled={rowBusy}
                              />
                            </label>
                            <button
                              type="submit"
                              disabled={rowBusy || resetPassword === '' || resetConfirm === ''}
                            >
                              {rowBusy ? 'Resetting...' : 'Reset password'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setResetId(null)}
                              disabled={rowBusy}
                            >
                              Cancel
                            </button>
                            <p className="admin-accounts__hint">
                              No current password is needed. The employee is signed out everywhere.
                            </p>
                          </form>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      </>
    )
  }

  return (
    <div className="admin-accounts">
      <h1>Employees</h1>
      <p className="admin-accounts__hint">
        Employees sign in with their Employee ID and a password that you set here.
        Deactivated employees cannot sign in, but their tickets are kept.
      </p>

      <form className="admin-employees__search" onSubmit={applySearch}>
        <label className="admin-accounts__field">
          <span>Search by Employee ID or name</span>
          <input
            value={search}
            maxLength={100}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(ev) => setSearch(ev.target.value.toUpperCase())}
            disabled={loading}
          />
        </label>
        <button type="submit" disabled={loading}>
          Search
        </button>
        {appliedSearch && (
          <button
            type="button"
            onClick={() => {
              setSearch('')
              runSearch('')
            }}
          >
            Clear
          </button>
        )}
      </form>

      <section className="admin-employees__section">
        <h2>Add an employee</h2>
        <form className="admin-accounts__add" onSubmit={handleAdd}>
          <label className="admin-accounts__field">
            <span>Employee ID</span>
            <input
              value={newId}
              maxLength={50}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              onChange={(ev) => setNewId(ev.target.value.toUpperCase())}
              disabled={adding}
            />
          </label>
          <label className="admin-accounts__field">
            <span>Full name</span>
            <input
              value={newName}
              maxLength={150}
              autoComplete="off"
              autoCapitalize="characters"
              onChange={(ev) => setNewName(ev.target.value.toUpperCase())}
              disabled={adding}
            />
          </label>
          <label className="admin-accounts__field">
            <span>Initial password</span>
            <input
              type="password"
              value={newPassword}
              maxLength={128}
              autoComplete="new-password"
              onChange={(ev) => setNewPassword(ev.target.value)}
              disabled={adding}
            />
          </label>
          <label className="admin-accounts__field">
            <span>Confirm password</span>
            <input
              type="password"
              value={newConfirm}
              maxLength={128}
              autoComplete="new-password"
              onChange={(ev) => setNewConfirm(ev.target.value)}
              disabled={adding}
            />
          </label>
          <button
            type="submit"
            disabled={
              busy ||
              newId.trim() === '' ||
              newName.trim() === '' ||
              newPassword === '' ||
              newConfirm === ''
            }
          >
            {adding ? 'Adding...' : 'Add employee'}
          </button>
          <p className="admin-accounts__hint admin-accounts__add-hint">
            Employee ID: 3 to 50 letters, digits, dots, hyphens or underscores. Password: 8
            to 128 characters.
          </p>
        </form>
      </section>

      <section className="admin-employees__section">
        <h2>Import employees from CSV</h2>
        <p className="admin-accounts__hint">
          One employee per row: <code>employee_id,full_name,password</code>. A header row is
          optional. The file is checked first; if any row has an error, nothing is added.
          Up to 1,000 rows and 1 MB.
        </p>
        <div className="admin-employees__import">
          <input
            key={importInputKey}
            type="file"
            accept=".csv,text/csv"
            onChange={(ev) => handleImportFileChange(ev.target.files?.[0] ?? null)}
            disabled={importing}
            aria-label="Employee CSV file"
          />
          <button
            type="button"
            onClick={handleCheckImport}
            disabled={busy || !importFile}
          >
            {importing && !importPreview ? 'Checking...' : 'Check file'}
          </button>
        </div>

        {importPreview && (
          <div className="admin-employees__preview" role="status">
            {importPreview.errors.length === 0 ? (
              <>
                <p className="admin-accounts__notice">
                  The file is valid: {importPreview.valid_rows} new employees, nothing has been
                  saved yet.
                </p>
                <div className="admin-accounts__actions">
                  <button type="button" onClick={handleSaveImport} disabled={importing}>
                    {importing ? 'Adding...' : `Add ${importPreview.valid_rows} employees`}
                  </button>
                  <button type="button" onClick={cancelImport} disabled={importing}>
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="admin-accounts__error">
                  {importPreview.errors.length} problem(s) found. Nothing was added. Fix the rows
                  below and check the file again.
                </p>
                <ul className="admin-employees__errors">
                  {importPreview.errors.map((err, index) => (
                    <li key={`${err.row}-${index}`}>
                      Row {err.row}: {err.message}
                    </li>
                  ))}
                </ul>
                <div className="admin-accounts__actions">
                  <button type="button" onClick={cancelImport} disabled={importing}>
                    Choose another file
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </section>

      {notice && (
        <p className="admin-accounts__notice" role="status">
          {notice}
        </p>
      )}
      {actionError && (
        <p className="admin-accounts__error" role="alert">
          {actionError}
        </p>
      )}

      {body}
    </div>
  )
}
