import { Paperclip, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useAdmin } from '../adminContext'
import {
  deleteTicketAttachment,
  downloadTicketAttachment,
  getTicketAttachments,
  uploadTicketAttachment,
} from '../api/adminPortal'
import { ApiError } from '../api/client'
import { formatDateTime, formatFileSize } from '../format'
import type { AdminAttachment } from '../types/admin'
import ErrorState from '@/components/ErrorState'
import LoadingState from '@/components/LoadingState'
import SectionCard from '@/components/SectionCard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

// Convenience checks only; the server enforces all of these
const MAX_BYTES = 10 * 1024 * 1024
const ACCEPT = '.png,.jpg,.jpeg,.pdf,.txt,.log,.csv,.docx,.xlsx'

export default function AdminTicketAttachments({
  ticketNumber,
}: {
  ticketNumber: string
}) {
  const { sessionExpired } = useAdmin()

  const [attachments, setAttachments] = useState<AdminAttachment[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false

    getTicketAttachments(ticketNumber)
      .then((data) => {
        if (!cancelled) setAttachments(data)
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          sessionExpired()
          return
        }
        setLoadError('Unable to load attachments. Please try again.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [ticketNumber, sessionExpired])

  function handleError(err: unknown, fallback: string) {
    if (err instanceof ApiError && err.status === 401) {
      sessionExpired()
      return
    }
    setActionError(err instanceof ApiError ? err.message : fallback)
  }

  function handleFileChange(selected: File | null) {
    setActionError(null)
    if (selected && selected.size > MAX_BYTES) {
      setActionError('The file is too large (maximum 10 MB).')
      if (inputRef.current) inputRef.current.value = ''
      setFile(null)
      return
    }
    setFile(selected)
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!file) return

    setActionError(null)
    setUploading(true)

    try {
      const created = await uploadTicketAttachment(ticketNumber, file)
      setAttachments((current) => [...current, created])
      setFile(null)
      if (inputRef.current) inputRef.current.value = ''
    } catch (err) {
      handleError(err, 'Unable to upload the file. Please try again.')
    } finally {
      setUploading(false)
    }
  }

  async function handleDownload(attachment: AdminAttachment) {
    setActionError(null)
    try {
      await downloadTicketAttachment(ticketNumber, attachment)
    } catch (err) {
      handleError(err, 'Unable to download this file.')
    }
  }

  async function handleDelete(attachment: AdminAttachment) {
    if (
      !window.confirm(
        `Delete "${attachment.original_filename}"? This cannot be undone.`,
      )
    ) {
      return
    }

    setActionError(null)
    setDeletingId(attachment.id)

    try {
      await deleteTicketAttachment(ticketNumber, attachment.id)
      setAttachments((current) => current.filter((a) => a.id !== attachment.id))
    } catch (err) {
      handleError(err, 'Unable to delete the file. Please try again.')
    } finally {
      setDeletingId(null)
    }
  }

  let list
  if (loading) {
    list = <LoadingState label="Loading attachments..." rows={2} />
  } else if (loadError) {
    list = <ErrorState message={loadError} />
  } else if (attachments.length === 0) {
    list = <p className="text-sm text-muted-foreground">No attachments yet.</p>
  } else {
    list = (
      <ul className="divide-y rounded-lg border">
        {attachments.map((a) => (
          <li key={a.id} className="flex items-center gap-3 p-3">
            <Paperclip aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <button
                type="button"
                className="max-w-full cursor-pointer text-left font-medium break-all text-primary hover:underline"
                onClick={() => handleDownload(a)}
              >
                {a.original_filename}
              </button>
              <p className="text-sm break-words text-muted-foreground">
                {formatFileSize(a.file_size_bytes)} &middot; {a.uploader_name ?? a.uploader_type} (
                {a.uploader_type === 'Admin' ? 'IT support' : 'Employee'}) &middot;{' '}
                {formatDateTime(a.uploaded_at)}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-destructive"
              onClick={() => handleDelete(a)}
              disabled={deletingId !== null}
              aria-label={`Delete ${a.original_filename}`}
            >
              <Trash2 aria-hidden="true" />
              <span className="hidden sm:inline">
                {deletingId === a.id ? 'Deleting...' : 'Delete'}
              </span>
            </Button>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <SectionCard title="Attachments">
      {list}

      <form className="space-y-2" onSubmit={handleUpload}>
        <Label htmlFor="admin-attachment-file">Add an attachment</Label>
        <Input
          id="admin-attachment-file"
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
          disabled={uploading}
        />
        <p className="text-sm text-muted-foreground">
          10 MB each. Allowed: PNG, JPG, PDF, TXT, LOG, CSV, DOCX, XLSX.
        </p>
        <Button type="submit" disabled={uploading || !file}>
          {uploading ? 'Uploading...' : 'Upload'}
        </Button>
      </form>

      {actionError && <ErrorState message={actionError} />}
    </SectionCard>
  )
}
