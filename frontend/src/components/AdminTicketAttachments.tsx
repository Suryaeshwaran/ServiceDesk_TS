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
    list = <p>Loading attachments...</p>
  } else if (loadError) {
    list = (
      <p className="admin-ticket__error" role="alert">
        {loadError}
      </p>
    )
  } else if (attachments.length === 0) {
    list = <p>No attachments yet.</p>
  } else {
    list = (
      <ul className="admin-ticket__list">
        {attachments.map((a) => (
          <li key={a.id} className="admin-ticket__file">
            <button
              type="button"
              className="admin-ticket__link"
              onClick={() => handleDownload(a)}
            >
              {a.original_filename}
            </button>
            <span className="admin-ticket__muted">
              {formatFileSize(a.file_size_bytes)} &middot;{' '}
              {a.uploader_name ?? a.uploader_type} (
              {a.uploader_type === 'Admin' ? 'IT support' : 'Employee'}) &middot;{' '}
              {formatDateTime(a.uploaded_at)}
            </span>
            <button
              type="button"
              onClick={() => handleDelete(a)}
              disabled={deletingId !== null}
            >
              {deletingId === a.id ? 'Deleting...' : 'Delete'}
            </button>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <section className="admin-ticket__section">
      <h2>Attachments</h2>
      {list}

      <form className="admin-ticket__form" onSubmit={handleUpload}>
        <label htmlFor="admin-attachment-file">Add an attachment</label>
        <input
          id="admin-attachment-file"
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
          disabled={uploading}
        />
        <p className="admin-ticket__hint">
          10 MB each. Allowed: PNG, JPG, PDF, TXT, LOG, CSV, DOCX, XLSX.
        </p>
        <button type="submit" disabled={uploading || !file}>
          {uploading ? 'Uploading...' : 'Upload'}
        </button>
      </form>

      {actionError && (
        <p className="admin-ticket__error" role="alert">
          {actionError}
        </p>
      )}
    </section>
  )
}
