import { useEffect, useState, type FormEvent } from 'react'
import { useAdmin } from '../adminContext'
import {
  createCategory,
  deactivateCategory,
  getCategories,
  reactivateCategory,
  updateCategory,
} from '../api/adminPortal'
import { ApiError } from '../api/client'
import type { CategoryAdminItem } from '../types/admin'
import './AdminCategoriesPage.css'

function describe(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    // Generic validation errors carry no readable message
    if (err.status === 422 && err.message === 'Request failed') {
      return 'Please check the name and description and try again.'
    }
    return err.message
  }
  return fallback
}

export default function AdminCategoriesPage() {
  const { sessionExpired } = useAdmin()

  const [categories, setCategories] = useState<CategoryAdminItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [newName, setNewName] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [adding, setAdding] = useState(false)

  const [editingId, setEditingId] = useState<number | null>(null)
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')

  const [busyId, setBusyId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const busy = adding || busyId !== null

  useEffect(() => {
    let cancelled = false

    getCategories()
      .then((data) => {
        if (!cancelled) setCategories(data)
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          sessionExpired()
          return
        }
        setLoadError('Unable to load categories. Please try again.')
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

  function replaceItem(updated: CategoryAdminItem) {
    setCategories((current) =>
      current.map((c) => (c.id === updated.id ? updated : c)),
    )
  }

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setActionError(null)
    setAdding(true)

    try {
      const created = await createCategory(newName.trim(), newDescription.trim())
      setCategories((current) => [...current, created])
      setNewName('')
      setNewDescription('')
    } catch (err) {
      handleError(err, 'Unable to add the category. Please try again.')
    } finally {
      setAdding(false)
    }
  }

  function startEdit(category: CategoryAdminItem) {
    setActionError(null)
    setEditingId(category.id)
    setEditName(category.name)
    setEditDescription(category.description ?? '')
  }

  async function handleSave(category: CategoryAdminItem) {
    const name = editName.trim()
    const description = editDescription.trim()

    const changes: { name?: string; description?: string | null } = {}
    if (name !== category.name) changes.name = name
    if ((description || null) !== category.description) {
      changes.description = description || null
    }

    if (Object.keys(changes).length === 0) {
      setEditingId(null)
      return
    }

    setActionError(null)
    setBusyId(category.id)

    try {
      replaceItem(await updateCategory(category.id, changes))
      setEditingId(null)
    } catch (err) {
      handleError(err, 'Unable to save the category. Please try again.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleToggle(category: CategoryAdminItem) {
    if (
      category.is_active &&
      !window.confirm(
        `Deactivate "${category.name}"? It will no longer appear on the new-ticket form. Existing tickets keep it.`,
      )
    ) {
      return
    }

    setActionError(null)
    setBusyId(category.id)

    try {
      replaceItem(
        category.is_active
          ? await deactivateCategory(category.id)
          : await reactivateCategory(category.id),
      )
    } catch (err) {
      handleError(err, 'Unable to change the category. Please try again.')
    } finally {
      setBusyId(null)
    }
  }

  let body
  if (loading) {
    body = <p>Loading categories...</p>
  } else if (loadError) {
    body = (
      <p className="admin-categories__error" role="alert">
        {loadError}
      </p>
    )
  } else {
    const activeCount = categories.filter((c) => c.is_active).length

    body = (
      <>
        <p className="admin-categories__muted">
          {categories.length} categories, {activeCount} active.
        </p>

        <div className="admin-categories__table-wrap">
          <table className="admin-categories__table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Description</th>
                <th>Status</th>
                <th>Tickets</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((c) => {
                const editing = editingId === c.id
                const rowBusy = busyId === c.id

                return (
                  <tr
                    key={c.id}
                    className={c.is_active ? '' : 'admin-categories__row--inactive'}
                  >
                    <td>
                      {editing ? (
                        <input
                          aria-label="Category name"
                          value={editName}
                          maxLength={100}
                          onChange={(e) => setEditName(e.target.value)}
                          disabled={rowBusy}
                        />
                      ) : (
                        c.name
                      )}
                    </td>
                    <td>
                      {editing ? (
                        <input
                          aria-label="Category description"
                          value={editDescription}
                          maxLength={255}
                          onChange={(e) => setEditDescription(e.target.value)}
                          disabled={rowBusy}
                        />
                      ) : (
                        (c.description ?? <span className="admin-categories__muted">-</span>)
                      )}
                    </td>
                    <td>{c.is_active ? 'Active' : 'Inactive'}</td>
                    <td>{c.ticket_count}</td>
                    <td>
                      <div className="admin-categories__actions">
                        {editing ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleSave(c)}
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
                              onClick={() => startEdit(c)}
                              disabled={busy}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggle(c)}
                              disabled={busy}
                            >
                              {rowBusy
                                ? 'Working...'
                                : c.is_active
                                  ? 'Deactivate'
                                  : 'Reactivate'}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </>
    )
  }

  return (
    <div className="admin-categories">
      <h1>Categories</h1>
      <p className="admin-categories__muted">
        Categories cannot be deleted. A deactivated category no longer appears
        on the new-ticket form, but stays on existing tickets and in the ticket
        filters. At least one category must stay active.
      </p>

      <form className="admin-categories__add" onSubmit={handleAdd}>
        <label className="admin-categories__field">
          <span>New category name</span>
          <input
            value={newName}
            maxLength={100}
            onChange={(e) => setNewName(e.target.value)}
            disabled={adding}
          />
        </label>
        <label className="admin-categories__field admin-categories__field--wide">
          <span>Description (optional)</span>
          <input
            value={newDescription}
            maxLength={255}
            onChange={(e) => setNewDescription(e.target.value)}
            disabled={adding}
          />
        </label>
        <button type="submit" disabled={busy || newName.trim() === ''}>
          {adding ? 'Adding...' : 'Add category'}
        </button>
      </form>

      {actionError && (
        <p className="admin-categories__error" role="alert">
          {actionError}
        </p>
      )}

      {body}
    </div>
  )
}