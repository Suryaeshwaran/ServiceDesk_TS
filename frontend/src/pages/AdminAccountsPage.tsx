import { Fragment, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '../adminContext'
import {
  createAdminAccount,
  deactivateAdmin,
  getAdmins,
  reactivateAdmin,
  renameAdmin,
  resetAdminPassword,
} from '../api/adminPortal'
import { ApiError } from '../api/client'
import { formatDateTime } from '../format'
import type { AdminAccountItem } from '../types/admin'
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

// Active first, then by name (the server returns the same order)
function sortAdmins(list: AdminAccountItem[]): AdminAccountItem[] {
  return [...list].sort(
    (a, b) =>
      Number(b.is_active) - Number(a.is_active) ||
      a.full_name.localeCompare(b.full_name) ||
      a.id - b.id,
  )
}

export default function AdminAccountsPage() {
  const { admin: me, sessionExpired } = useAdmin()

  const [admins, setAdmins] = useState<AdminAccountItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [newId, setNewId] = useState('')
  const [newName, setNewName] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [newConfirm, setNewConfirm] = useState('')
  const [adding, setAdding] = useState(false)

  const [editingId, setEditingId] = useState<number | null>(null)
  const [editName, setEditName] = useState('')

  const [resetId, setResetId] = useState<number | null>(null)
  const [resetPassword, setResetPassword] = useState('')
  const [resetConfirm, setResetConfirm] = useState('')

  const [busyId, setBusyId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const busy = adding || busyId !== null

  useEffect(() => {
    let cancelled = false

    getAdmins()
      .then((data) => {
        if (!cancelled) setAdmins(data)
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          sessionExpired()
          return
        }
        setLoadError('Unable to load administrators. Please try again.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [sessionExpired])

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

  function replaceItem(updated: AdminAccountItem) {
    setAdmins((current) =>
      sortAdmins(current.map((a) => (a.id === updated.id ? updated : a))),
    )
  }

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    clearMessages()

    if (newPassword !== newConfirm) {
      setActionError('The passwords do not match.')
      return
    }

    setAdding(true)
    try {
      const created = await createAdminAccount(newId.trim(), newName.trim(), newPassword)
      setAdmins((current) => sortAdmins([...current, created]))
      setNotice(
        `${created.full_name} (${created.admin_id}) was added. Share the initial password with them privately.`,
      )
      setNewId('')
      setNewName('')
      setNewPassword('')
      setNewConfirm('')
    } catch (err) {
      handleError(err, 'Unable to add the administrator. Please try again.')
    } finally {
      setAdding(false)
    }
  }

  function startEdit(target: AdminAccountItem) {
    clearMessages()
    setResetId(null)
    setEditingId(target.id)
    setEditName(target.full_name)
  }

  async function handleSaveName(target: AdminAccountItem) {
    const name = editName.trim()
    if (name === target.full_name) {
      setEditingId(null)
      return
    }

    clearMessages()
    setBusyId(target.id)
    try {
      replaceItem(await renameAdmin(target.id, name))
      setEditingId(null)
    } catch (err) {
      handleError(err, 'Unable to save the name. Please try again.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleToggle(target: AdminAccountItem) {
    if (target.is_active) {
      const tickets =
        target.active_ticket_count > 0
          ? ` They still have ${target.active_ticket_count} active ticket(s) assigned; reassign those from the ticket pages.`
          : ''
      if (
        !window.confirm(
          `Deactivate ${target.full_name}? They will be signed out everywhere and cannot sign in until reactivated.${tickets}`,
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
          ? await deactivateAdmin(target.id)
          : await reactivateAdmin(target.id),
      )
    } catch (err) {
      handleError(err, 'Unable to change the account. Please try again.')
    } finally {
      setBusyId(null)
    }
  }

  function startReset(target: AdminAccountItem) {
    clearMessages()
    setEditingId(null)
    setResetId(target.id)
    setResetPassword('')
    setResetConfirm('')
  }

  async function handleReset(target: AdminAccountItem) {
    clearMessages()

    if (resetPassword !== resetConfirm) {
      setActionError('The passwords do not match.')
      return
    }

    setBusyId(target.id)
    try {
      await resetAdminPassword(target.id, resetPassword)
      setResetId(null)
      setResetPassword('')
      setResetConfirm('')
      setNotice(
        `Password reset for ${target.full_name}. They were signed out everywhere. Share the new password with them privately.`,
      )
    } catch (err) {
      handleError(err, 'Unable to reset the password. Please try again.')
    } finally {
      setBusyId(null)
    }
  }

  function resetForm(a: AdminAccountItem, rowBusy: boolean) {
    return (
      <form
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_auto] lg:items-end"
        onSubmit={(e) => {
          e.preventDefault()
          void handleReset(a)
        }}
      >
        <label className="space-y-1 text-sm font-medium">
          <span>New password for {a.full_name}</span>
          <Input
            type="password"
            autoComplete="new-password"
            value={resetPassword}
            maxLength={128}
            onChange={(e) => setResetPassword(e.target.value)}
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
            onChange={(e) => setResetConfirm(e.target.value)}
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
          8 to 128 characters. They are signed out everywhere.
        </p>
      </form>
    )
  }

  function nameCell(a: AdminAccountItem, rowBusy: boolean) {
    if (editingId === a.id) {
      return (
        <Input
          aria-label="Full name"
          value={editName}
          maxLength={150}
          onChange={(e) => setEditName(e.target.value)}
          disabled={rowBusy}
        />
      )
    }
    return (
      <span className="font-medium break-words">
        {a.full_name}
        {a.id === me.id && (
          <Badge variant="outline" className="ml-2 align-middle">
            You
          </Badge>
        )}
      </span>
    )
  }

  function statusBadge(a: AdminAccountItem) {
    return a.is_active ? (
      <Badge variant="outline">Active</Badge>
    ) : (
      <Badge variant="secondary">Inactive</Badge>
    )
  }

  function activeTickets(a: AdminAccountItem) {
    return `${a.active_ticket_count}${
      !a.is_active && a.active_ticket_count > 0 ? ' (still assigned)' : ''
    }`
  }

  function actions(a: AdminAccountItem, rowBusy: boolean) {
    const isMe = a.id === me.id
    if (editingId === a.id) {
      return (
        <>
          <Button
            type="button"
            size="sm"
            onClick={() => handleSaveName(a)}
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
        <Button type="button" size="sm" variant="outline" onClick={() => startEdit(a)} disabled={busy}>
          Rename
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => handleToggle(a)}
          disabled={busy || isMe}
          title={isMe ? 'You cannot deactivate your own account' : undefined}
        >
          {rowBusy ? 'Working...' : a.is_active ? 'Deactivate' : 'Reactivate'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => startReset(a)}
          disabled={busy || isMe}
          title={isMe ? 'Use Change my password to change your own password' : undefined}
        >
          Reset password
        </Button>
      </>
    )
  }

  let body
  if (loading) {
    body = <LoadingState label="Loading administrators..." rows={4} />
  } else if (loadError) {
    body = <ErrorState message={loadError} />
  } else if (admins.length === 0) {
    body = <EmptyState title="No administrators yet" />
  } else {
    const activeCount = admins.filter((a) => a.is_active).length

    body = (
      <>
        <p className="m-0 mb-3 text-sm text-muted-foreground">
          {admins.length} administrators, {activeCount} active.
        </p>

        <ul className="m-0 list-none space-y-3 p-0 xl:hidden">
          {admins.map((a) => {
            const rowBusy = busyId === a.id
            return (
              <li
                key={a.id}
                className={cn(
                  'space-y-3 rounded-xl border bg-card p-4 text-left',
                  !a.is_active && 'text-muted-foreground',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">{nameCell(a, rowBusy)}</div>
                  {statusBadge(a)}
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                  <dt className="text-muted-foreground">Administrator ID</dt>
                  <dd className="m-0 break-words">{a.admin_id}</dd>
                  <dt className="text-muted-foreground">Last sign-in</dt>
                  <dd className="m-0">{a.last_login_at ? formatDateTime(a.last_login_at) : 'Never'}</dd>
                  <dt className="text-muted-foreground">Active tickets</dt>
                  <dd className="m-0">{activeTickets(a)}</dd>
                </dl>
                {resetId === a.id ? (
                  resetForm(a, rowBusy)
                ) : (
                  <div className="flex flex-wrap gap-2">{actions(a, rowBusy)}</div>
                )}
              </li>
            )
          })}
        </ul>

        <div className="hidden rounded-xl border bg-card xl:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Administrator ID</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead>Active tickets</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {admins.map((a) => {
                const rowBusy = busyId === a.id
                return (
                  <Fragment key={a.id}>
                    <TableRow className={a.is_active ? '' : 'text-muted-foreground'}>
                      <TableCell className="min-w-44 whitespace-normal">{nameCell(a, rowBusy)}</TableCell>
                      <TableCell>{a.admin_id}</TableCell>
                      <TableCell>{statusBadge(a)}</TableCell>
                      <TableCell>{a.last_login_at ? formatDateTime(a.last_login_at) : 'Never'}</TableCell>
                      <TableCell>{activeTickets(a)}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-2">{actions(a, rowBusy)}</div>
                      </TableCell>
                    </TableRow>

                    {resetId === a.id && (
                      <TableRow>
                        <TableCell colSpan={6} className="whitespace-normal">
                          {resetForm(a, rowBusy)}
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
        title="Administrators"
        description="Every administrator has the same access. Accounts cannot be deleted, only deactivated. At least one administrator always stays active."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/account/password">Change my password</Link>
          </Button>
        }
      />

      <SectionCard title="Add an administrator">
        <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" onSubmit={handleAdd}>
          <label className="space-y-1 text-sm font-medium">
            <span>Administrator ID</span>
            <Input
              value={newId}
              maxLength={50}
              autoComplete="off"
              onChange={(e) => setNewId(e.target.value)}
              disabled={adding}
            />
          </label>
          <label className="space-y-1 text-sm font-medium">
            <span>Full name</span>
            <Input
              value={newName}
              maxLength={150}
              autoComplete="off"
              onChange={(e) => setNewName(e.target.value)}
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
              onChange={(e) => setNewPassword(e.target.value)}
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
              onChange={(e) => setNewConfirm(e.target.value)}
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
              {adding ? 'Adding...' : 'Add administrator'}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground sm:col-span-2 xl:col-span-4">
            ID: 3 to 50 letters, digits, dots, hyphens or underscores. Password: 8
            to 128 characters. Give the password to the person privately; they can
            change it themselves afterwards.
          </p>
        </form>
      </SectionCard>

      {notice && <SuccessNotice>{notice}</SuccessNotice>}
      {actionError && <ErrorState message={actionError} />}

      {body}
    </div>
  )
}
