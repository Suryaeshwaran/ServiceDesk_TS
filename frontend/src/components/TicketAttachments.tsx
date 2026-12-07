import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import {
  deleteTicketAttachment,
  downloadTicketAttachment,
  getTicketAttachments,
  uploadTicketAttachment,
} from '../api/employeePortal'
import { useEmployee } from '../employeeContext'
import { formatDateTime, formatFileSize } from '../format'
import type { Attachment } from '../types/ticket'
import './TicketAttachments.css'

// Convenience checks only; the server enforces all of these
const MAX_FILES = 5
const MAX_BYTES = 10 * 1024 * 1024
const ACCEPT = '.png,.jpg,.jpeg,.pdf,.txt,.log,.csv,.docx,.xlsx'

const UPLOADER_LABELS: Record<string, string> = {
  Employee: 'You',
  Admin: 'IT support',
}

interface Props {
  ticketNumber: string
  canDelete: boolean
}

export default function TicketAttachments({ ticketNumber, canDelete }: Props) {
  const { sessionExpired } = useEmployee()
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)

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

  // The limit applies to the employee's own uploads, not files added by IT
  const ownUploads = attachments.filter((a) => a.uploader_type === 'Employee').length
  const limitReached = ownUploads >= MAX_FILES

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
      if (err instanceof ApiError && err.status === 401) {
        sessionExpired()
        return
      }
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Unable to upload the file. Please try again.',
      )
    } finally {
      setUploading(false)
    }
  }

  async function handleDownload(attachment: Attachment) {
    setActionError(null)
    try {
      await downloadTicketAttachment(ticketNumber, attachment)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        sessionExpired()
        return
      }
      setActionError(
        err instanceof ApiError ? err.message : 'Unable to download this file.',
      )
    }
  }

  async function handleDelete(attachment: Attachment) {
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
      if (err instanceof ApiError && err.status === 401) {
        sessionExpired()
        return
      }
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Unable to delete the file. Please try again.',
      )
    } finally {
      setDeletingId(null)
    }
  }

  let list
  if (loading) {
    list = <p>Loading attachments...</p>
  } else if (loadError) {
    list = (
      <p className="ticket-attachments__error" role="alert">
        {loadError}
      </p>
    )
  } else if (attachments.length === 0) {
    list = <p>No attachments yet.</p>
  } else {
    list = (
      <ul className="ticket-attachments__list">
        {attachments.map((a) => (
          <li key={a.id} className="ticket-attachments__item">
            <button
              type="button"
              className="ticket-attachments__link"
              onClick={() => handleDownload(a)}
            >
              {a.original_filename}
            </button>
            <span className="ticket-attachments__meta">
              {' '}
              {formatFileSize(a.file_size_bytes)} &middot;{' '}
              {UPLOADER_LABELS[a.uploader_type] ?? a.uploader_type} &middot;{' '}
              {formatDateTime(a.uploaded_at)}
            </span>
              {canDelete && a.uploader_type === 'Employee' && (
              <button
                type="button"
                className="ticket-attachments__delete"
                onClick={() => handleDelete(a)}
                disabled={deletingId !== null}
              >
                {deletingId === a.id ? 'Deleting...' : 'Delete'}
              </button>
            )}
          </li>
        ))}
      </ul>
    )
  }

  return (
    <section className="ticket-attachments">
      <h2>Attachments</h2>
      {list}

      {limitReached ? (
        <p>You have reached the limit of {MAX_FILES} uploaded files for this ticket.</p>
      ) : (
        <form onSubmit={handleUpload} className="ticket-attachments__form">
          <label htmlFor="attachment-file">Add an attachment</label>
          <input
            id="attachment-file"
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
            disabled={uploading}
          />
          <p className="ticket-attachments__hint">
            Up to {MAX_FILES} files, 10 MB each. Allowed: PNG, JPG, PDF, TXT,
            LOG, CSV, DOCX, XLSX.
          </p>
          <button type="submit" disabled={uploading || !file}>
            {uploading ? 'Uploading...' : 'Upload'}
          </button>
        </form>
      )}

      {actionError && (
        <p className="ticket-attachments__error" role="alert">
          {actionError}
        </p>
      )}
    </section>
  )
}
