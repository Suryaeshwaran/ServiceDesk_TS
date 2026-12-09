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
import EmptyState from '../components/EmptyState'
import ErrorState from '../components/ErrorState'
import LoadingState from '../components/LoadingState'
import PageHeader from '../components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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

  function nameField(c: CategoryAdminItem, rowBusy: boolean) {
    return editingId === c.id ? (
      <Input
        aria-label="Category name"
        value={editName}
        maxLength={100}
        onChange={(e) => setEditName(e.target.value)}
        disabled={rowBusy}
      />
    ) : (
      <span className="font-medium break-words">{c.name}</span>
    )
  }

  function descriptionField(c: CategoryAdminItem, rowBusy: boolean) {
    return editingId === c.id ? (
      <Input
        aria-label="Category description"
        value={editDescription}
        maxLength={255}
        onChange={(e) => setEditDescription(e.target.value)}
        disabled={rowBusy}
      />
    ) : (
      (c.description ?? <span className="text-muted-foreground">-</span>)
    )
  }

  function statusBadge(c: CategoryAdminItem) {
    return c.is_active ? (
      <Badge variant="outline">Active</Badge>
    ) : (
      <Badge variant="secondary">Inactive</Badge>
    )
  }

  function actions(c: CategoryAdminItem, rowBusy: boolean) {
    return editingId === c.id ? (
      <>
        <Button
          type="button"
          size="sm"
          onClick={() => handleSave(c)}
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
    ) : (
      <>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => startEdit(c)}
          disabled={busy}
        >
          Edit
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => handleToggle(c)}
          disabled={busy}
        >
          {rowBusy ? 'Working...' : c.is_active ? 'Deactivate' : 'Reactivate'}
        </Button>
      </>
    )
  }

  let body
  if (loading) {
    body = <LoadingState label="Loading categories..." rows={4} />
  } else if (loadError) {
    body = <ErrorState message={loadError} />
  } else if (categories.length === 0) {
    body = <EmptyState title="No categories yet" />
  } else {
    const activeCount = categories.filter((c) => c.is_active).length

    body = (
      <>
        <p className="m-0 mb-3 text-sm text-muted-foreground">
          {categories.length} categories, {activeCount} active.
        </p>

        <ul className="m-0 list-none space-y-3 p-0 md:hidden">
          {categories.map((c) => {
            const rowBusy = busyId === c.id
            return (
              <li
                key={c.id}
                className={cn(
                  'space-y-2 rounded-xl border bg-card p-4 text-left',
                  !c.is_active && 'text-muted-foreground',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">{nameField(c, rowBusy)}</div>
                  {editingId !== c.id && statusBadge(c)}
                </div>
                <div className="text-sm break-words">{descriptionField(c, rowBusy)}</div>
                <p className="m-0 text-sm text-muted-foreground">
                  {c.ticket_count} ticket{c.ticket_count === 1 ? '' : 's'}
                </p>
                <div className="flex flex-wrap gap-2">{actions(c, rowBusy)}</div>
              </li>
            )
          })}
        </ul>

        <div className="hidden rounded-xl border bg-card md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Tickets</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {categories.map((c) => {
                const rowBusy = busyId === c.id
                return (
                  <TableRow
                    key={c.id}
                    className={c.is_active ? '' : 'text-muted-foreground'}
                  >
                    <TableCell className="min-w-40 whitespace-normal">
                      {nameField(c, rowBusy)}
                    </TableCell>
                    <TableCell className="min-w-48 whitespace-normal">
                      {descriptionField(c, rowBusy)}
                    </TableCell>
                    <TableCell>{statusBadge(c)}</TableCell>
                    <TableCell>{c.ticket_count}</TableCell>
                    <TableCell>
                      <div className="flex gap-2">{actions(c, rowBusy)}</div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      </>
    )
  }

  return (
    <div>
      <PageHeader
        title="Categories"
        description="Categories cannot be deleted. A deactivated category no longer appears on the new-ticket form, but stays on existing tickets and in the ticket filters. At least one category must stay active."
      />

      <form
        className="mb-4 grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-[1fr_2fr_auto] lg:items-end"
        onSubmit={handleAdd}
      >
        <div className="space-y-1">
          <Label htmlFor="new-category-name">New category name</Label>
          <Input
            id="new-category-name"
            value={newName}
            maxLength={100}
            onChange={(e) => setNewName(e.target.value)}
            disabled={adding}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="new-category-description">Description (optional)</Label>
          <Input
            id="new-category-description"
            value={newDescription}
            maxLength={255}
            onChange={(e) => setNewDescription(e.target.value)}
            disabled={adding}
          />
        </div>
        <Button type="submit" disabled={busy || newName.trim() === ''}>
          {adding ? 'Adding...' : 'Add category'}
        </Button>
      </form>

      {actionError && (
        <div className="mb-4">
          <ErrorState message={actionError} />
        </div>
      )}

      {body}
    </div>
  )
}
