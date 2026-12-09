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
import EmptyState from '../components/EmptyState'
import ErrorState from '../components/ErrorState'
import LoadingState from '../components/LoadingState'
import PageHeader from '../components/PageHeader'
import SectionCard from '../components/SectionCard'
import SuccessNotice from '../components/SuccessNotice'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'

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

  function resetForm(e: AdminEmployeeItem, rowBusy: boolean) {
    return (
      <form
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_auto] lg:items-end"
        onSubmit={(ev) => {
          ev.preventDefault()
          void handleReset(e)
        }}
      >
        <label className="space-y-1 text-sm font-medium">
          <span>New password for {e.employee_id}</span>
          <Input
            type="password"
            autoComplete="new-password"
            value={resetPassword}
            maxLength={128}
            onChange={(ev) => setResetPassword(ev.target.value)}
            disabled={rowBusy}
          />
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span>Confirm new password</span>
          <Input
            type="password"
            autoComplete="new-password"
            value={resetConfirm}
            maxLength={128}
            onChange={(ev) => setResetConfirm(ev.target.value)}
            disabled={rowBusy}
          />
        </label>
        <Button type="submit" disabled={rowBusy || resetPassword === '' || resetConfirm === ''}>
          {rowBusy ? 'Resetting...' : 'Reset password'}
        </Button>
        <Button type="button" variant="outline" onClick={() => setResetId(null)} disabled={rowBusy}>
          Cancel
        </Button>
        <p className="text-sm text-muted-foreground sm:col-span-2 lg:col-span-4">
          No current password is needed. The employee is signed out everywhere.
        </p>
      </form>
    )
  }

  function nameCell(e: AdminEmployeeItem, rowBusy: boolean) {
    return editingId === e.id ? (
      <Input
        aria-label="Full name"
        value={editName}
        maxLength={150}
        autoCapitalize="characters"
        onChange={(ev) => setEditName(ev.target.value.toUpperCase())}
        disabled={rowBusy}
      />
    ) : (
      <span className="font-medium break-words">{e.full_name}</span>
    )
  }

  function statusBadge(e: AdminEmployeeItem) {
    return e.is_active ? (
      <Badge variant="outline">Active</Badge>
    ) : (
      <Badge variant="secondary">Inactive</Badge>
    )
  }

  function actions(e: AdminEmployeeItem, rowBusy: boolean) {
    if (editingId === e.id) {
      return (
        <>
          <Button
            type="button"
            size="sm"
            onClick={() => handleSaveName(e)}
            disabled={rowBusy || editName.trim() === ''}
          >
            {rowBusy ? 'Saving...' : 'Save'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setEditingId(null)}
            disabled={rowBusy}
          >
            Cancel
          </Button>
        </>
      )
    }
    return (
      <>
        <Button type="button" size="sm" variant="outline" onClick={() => startEdit(e)} disabled={busy}>
          Rename
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => startReset(e)} disabled={busy}>
          Reset password
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => handleToggle(e)} disabled={busy}>
          {rowBusy ? 'Working...' : e.is_active ? 'Deactivate' : 'Activate'}
        </Button>
      </>
    )
  }

  let body
  if (loading) {
    body = <LoadingState label="Loading employees..." rows={5} />
  } else if (loadError) {
    body = <ErrorState message={loadError} />
  } else if (employees.length === 0) {
    body = (
      <EmptyState
        title={appliedSearch ? 'No employees match that search.' : 'No employees yet.'}
      />
    )
  } else {
    const activeCount = employees.filter((e) => e.is_active).length
    const withoutPassword = employees.filter((e) => !e.has_password).length

    body = (
      <>
        <p className="m-0 mb-3 text-sm text-muted-foreground">
          {employees.length} shown, {activeCount} active
          {withoutPassword > 0 ? `, ${withoutPassword} without a password` : ''}.
        </p>

        <ul className="m-0 list-none space-y-3 p-0 xl:hidden">
          {employees.map((e) => {
            const rowBusy = busyId === e.id
            return (
              <li
                key={e.id}
                className={cn(
                  'space-y-3 rounded-xl border bg-card p-4 text-left',
                  !e.is_active && 'text-muted-foreground',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-sm text-muted-foreground">{e.employee_id}</div>
                    {nameCell(e, rowBusy)}
                  </div>
                  {statusBadge(e)}
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                  <dt className="text-muted-foreground">Password</dt>
                  <dd className="m-0">{e.has_password ? 'Set' : 'Not set'}</dd>
                  <dt className="text-muted-foreground">Last sign-in</dt>
                  <dd className="m-0">{e.last_login_at ? formatDateTime(e.last_login_at) : 'Never'}</dd>
                  <dt className="text-muted-foreground">Tickets</dt>
                  <dd className="m-0">{e.ticket_count}</dd>
                </dl>
                {resetId === e.id ? (
                  resetForm(e, rowBusy)
                ) : (
                  <div className="flex flex-wrap gap-2">{actions(e, rowBusy)}</div>
                )}
              </li>
            )
          })}
        </ul>

        <div className="hidden rounded-xl border bg-card xl:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Employee ID</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Password</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead>Tickets</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {employees.map((e) => {
                const rowBusy = busyId === e.id
                return (
                  <Fragment key={e.id}>
                    <TableRow className={e.is_active ? '' : 'text-muted-foreground'}>
                      <TableCell>{e.employee_id}</TableCell>
                      <TableCell className="min-w-44 whitespace-normal">{nameCell(e, rowBusy)}</TableCell>
                      <TableCell>{statusBadge(e)}</TableCell>
                      <TableCell>{e.has_password ? 'Set' : 'Not set'}</TableCell>
                      <TableCell>{e.last_login_at ? formatDateTime(e.last_login_at) : 'Never'}</TableCell>
                      <TableCell>{e.ticket_count}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-2">{actions(e, rowBusy)}</div>
                      </TableCell>
                    </TableRow>

                    {resetId === e.id && (
                      <TableRow>
                        <TableCell colSpan={7} className="whitespace-normal">
                          {resetForm(e, rowBusy)}
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                )
              })}
            </TableBody>
          </Table>
        </div>
      </>
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Employees"
        description="Employees sign in with their Employee ID and a password that you set here. Deactivated employees cannot sign in, but their tickets are kept."
      />

      <form className="flex flex-wrap items-end gap-2" onSubmit={applySearch}>
        <label className="w-full space-y-1 text-sm font-medium sm:w-80">
          <span>Search by Employee ID or name</span>
          <Input
            value={search}
            maxLength={100}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(ev) => setSearch(ev.target.value.toUpperCase())}
            disabled={loading}
          />
        </label>
        <Button type="submit" disabled={loading}>
          Search
        </Button>
        {appliedSearch && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSearch('')
              runSearch('')
            }}
          >
            Clear
          </Button>
        )}
      </form>

      <SectionCard title="Add an employee">
        <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" onSubmit={handleAdd}>
          <label className="space-y-1 text-sm font-medium">
            <span>Employee ID</span>
            <Input
              value={newId}
              maxLength={50}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              onChange={(ev) => setNewId(ev.target.value.toUpperCase())}
              disabled={adding}
            />
          </label>
          <label className="space-y-1 text-sm font-medium">
            <span>Full name</span>
            <Input
              value={newName}
              maxLength={150}
              autoComplete="off"
              autoCapitalize="characters"
              onChange={(ev) => setNewName(ev.target.value.toUpperCase())}
              disabled={adding}
            />
          </label>
          <label className="space-y-1 text-sm font-medium">
            <span>Initial password</span>
            <Input
              type="password"
              value={newPassword}
              maxLength={128}
              autoComplete="new-password"
              onChange={(ev) => setNewPassword(ev.target.value)}
              disabled={adding}
            />
          </label>
          <label className="space-y-1 text-sm font-medium">
            <span>Confirm password</span>
            <Input
              type="password"
              value={newConfirm}
              maxLength={128}
              autoComplete="new-password"
              onChange={(ev) => setNewConfirm(ev.target.value)}
              disabled={adding}
            />
          </label>
          <div className="sm:col-span-2 xl:col-span-4">
            <Button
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
            </Button>
          </div>
          <p className="text-sm text-muted-foreground sm:col-span-2 xl:col-span-4">
            Employee ID: 3 to 50 letters, digits, dots, hyphens or underscores. Password: 8
            to 128 characters.
          </p>
        </form>
      </SectionCard>

      <SectionCard title="Import employees from CSV">
        <p className="text-sm text-muted-foreground">
          One employee per row:{' '}
          <code className="rounded bg-muted px-1 py-0.5 text-xs">employee_id,full_name,password</code>
          . A header row is optional. The file is checked first; if any row has an error, nothing
          is added. Up to 1,000 rows and 1 MB.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Input
            key={importInputKey}
            type="file"
            accept=".csv,text/csv"
            className="max-w-full sm:max-w-sm"
            onChange={(ev) => handleImportFileChange(ev.target.files?.[0] ?? null)}
            disabled={importing}
            aria-label="Employee CSV file"
          />
          <Button type="button" variant="outline" onClick={handleCheckImport} disabled={busy || !importFile}>
            {importing && !importPreview ? 'Checking...' : 'Check file'}
          </Button>
        </div>

        {importPreview && (
          <div className="space-y-3" role="status">
            {importPreview.errors.length === 0 ? (
              <>
                <SuccessNotice>
                  The file is valid: {importPreview.valid_rows} new employees, nothing has been
                  saved yet.
                </SuccessNotice>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={handleSaveImport} disabled={importing}>
                    {importing ? 'Adding...' : `Add ${importPreview.valid_rows} employees`}
                  </Button>
                  <Button type="button" variant="outline" onClick={cancelImport} disabled={importing}>
                    Cancel
                  </Button>
                </div>
              </>
            ) : (
              <>
                <ErrorState
                  message={`${importPreview.errors.length} problem(s) found. Nothing was added. Fix the rows below and check the file again.`}
                />
                <ul className="max-h-72 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-destructive">
                  {importPreview.errors.map((err, index) => (
                    <li key={`${err.row}-${index}`}>
                      Row {err.row}: {err.message}
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" onClick={cancelImport} disabled={importing}>
                    Choose another file
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
      </SectionCard>

      {notice && <SuccessNotice>{notice}</SuccessNotice>}
      {actionError && <ErrorState message={actionError} />}

      {body}
    </div>
  )
}
