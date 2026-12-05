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
import './AdminAccountsPage.css'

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

  let body
  if (loading) {
    body = <p>Loading administrators...</p>
  } else if (loadError) {
    body = (
      <p className="admin-accounts__error" role="alert">
        {loadError}
      </p>
    )
  } else {
    const activeCount = admins.filter((a) => a.is_active).length

    body = (
      <>
        <p className="admin-accounts__hint">
          {admins.length} administrators, {activeCount} active.
        </p>

        <div className="admin-accounts__table-wrap">
          <table className="admin-accounts__table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Administrator ID</th>
                <th>Status</th>
                <th>Last sign-in</th>
                <th>Active tickets</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {admins.map((a) => {
                const isMe = a.id === me.id
                const editing = editingId === a.id
                const resetting = resetId === a.id
                const rowBusy = busyId === a.id

                return (
                  <Fragment key={a.id}>
                    <tr className={a.is_active ? '' : 'admin-accounts__row--inactive'}>
                      <td>
                        {editing ? (
                          <input
                            aria-label="Full name"
                            value={editName}
                            maxLength={150}
                            onChange={(e) => setEditName(e.target.value)}
                            disabled={rowBusy}
                          />
                        ) : (
                          <>
                            {a.full_name}
                            {isMe && <span className="admin-accounts__you">You</span>}
                          </>
                        )}
                      </td>
                      <td>{a.admin_id}</td>
                      <td>{a.is_active ? 'Active' : 'Inactive'}</td>
                      <td>
                        {a.last_login_at ? formatDateTime(a.last_login_at) : 'Never'}
                      </td>
                      <td>
                        {a.active_ticket_count}
                        {!a.is_active && a.active_ticket_count > 0
                          ? ' (still assigned)'
                          : ''}
                      </td>
                      <td>
                        <div className="admin-accounts__actions">
                          {editing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleSaveName(a)}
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
                              <button
                                type="button"
                                onClick={() => startEdit(a)}
                                disabled={busy}
                              >
                                Rename
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggle(a)}
                                disabled={busy || isMe}
                                title={
                                  isMe ? 'You cannot deactivate your own account' : undefined
                                }
                              >
                                {rowBusy
                                  ? 'Working...'
                                  : a.is_active
                                    ? 'Deactivate'
                                    : 'Reactivate'}
                              </button>
                              <button
                                type="button"
                                onClick={() => startReset(a)}
                                disabled={busy || isMe}
                                title={
                                  isMe
                                    ? 'Use Change my password to change your own password'
                                    : undefined
                                }
                              >
                                Reset password
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>

                    {resetting && (
                      <tr>
                        <td colSpan={6}>
                          <form
                            className="admin-accounts__reset"
                            onSubmit={(e) => {
                              e.preventDefault()
                              void handleReset(a)
                            }}
                          >
                            <label className="admin-accounts__field">
                              <span>New password for {a.full_name}</span>
                              <input
                                type="password"
                                autoComplete="new-password"
                                value={resetPassword}
                                maxLength={128}
                                onChange={(e) => setResetPassword(e.target.value)}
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
                                onChange={(e) => setResetConfirm(e.target.value)}
                                disabled={rowBusy}
                              />
                            </label>
                            <button
                              type="submit"
                              disabled={
                                rowBusy || resetPassword === '' || resetConfirm === ''
                              }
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
                              8 to 128 characters. They are signed out everywhere.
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
      <h1>Administrators</h1>
      <p className="admin-accounts__hint">
        Every administrator has the same access. Accounts cannot be deleted,
        only deactivated. At least one administrator always stays active.{' '}
        <Link to="/admin/account/password">Change my password</Link>
      </p>

      <form className="admin-accounts__add" onSubmit={handleAdd}>
        <label className="admin-accounts__field">
          <span>Administrator ID</span>
          <input
            value={newId}
            maxLength={50}
            autoComplete="off"
            onChange={(e) => setNewId(e.target.value)}
            disabled={adding}
          />
        </label>
        <label className="admin-accounts__field">
          <span>Full name</span>
          <input
            value={newName}
            maxLength={150}
            autoComplete="off"
            onChange={(e) => setNewName(e.target.value)}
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
            onChange={(e) => setNewPassword(e.target.value)}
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
            onChange={(e) => setNewConfirm(e.target.value)}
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
          {adding ? 'Adding...' : 'Add administrator'}
        </button>
        <p className="admin-accounts__hint admin-accounts__add-hint">
          ID: 3 to 50 letters, digits, dots, hyphens or underscores. Password: 8
          to 128 characters. Give the password to the person privately; they can
          change it themselves afterwards.
        </p>
      </form>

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
