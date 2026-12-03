from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Request,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from admin_auth import ROLE_ADMINISTRATOR, require_roles
from attachment_service import (
    MAX_FILE_SIZE_BYTES,
    AttachmentError,
    remove_file,
    resolve_path,
    save_file,
    validate_upload,
)
from database import get_db
from models import AdminUser, AuditLog, Ticket, TicketAttachment, TicketComment
from schemas import AdminAttachmentPublic, AdminCommentPublic, CommentCreateRequest

router = APIRouter(prefix="/api/admin/tickets", tags=["admin-ticket-content"])


# ---------- helpers ----------


def _get_ticket(db: Session, ticket_number: str) -> Ticket:
    ticket = db.scalar(
        select(Ticket).where(Ticket.ticket_number == ticket_number.strip().upper())
    )
    if ticket is None:
        raise HTTPException(status_code=404, detail="Ticket not found")
    return ticket


def _get_attachment(db: Session, ticket: Ticket, attachment_id: int) -> TicketAttachment:
    attachment = db.scalar(
        select(TicketAttachment).where(
            TicketAttachment.id == attachment_id,
            TicketAttachment.ticket_id == ticket.id,
        )
    )
    if attachment is None:
        raise HTTPException(status_code=404, detail="Attachment not found")
    return attachment


def _comment_out(c: TicketComment) -> AdminCommentPublic:
    if c.author_type == "Admin" and c.admin:
        name = c.admin.full_name
    elif c.author_type == "Employee" and c.employee:
        name = c.employee.full_name
    else:
        name = None
    return AdminCommentPublic(
        id=c.id,
        author_type=c.author_type,
        author_name=name,
        comment=c.comment,
        created_at=c.created_at,
    )


def _attachment_out(a: TicketAttachment) -> AdminAttachmentPublic:
    if a.uploader_type == "Admin" and a.admin:
        name = a.admin.full_name
    elif a.uploader_type == "Employee" and a.employee:
        name = a.employee.full_name
    else:
        name = None
    return AdminAttachmentPublic(
        id=a.id,
        original_filename=a.original_filename,
        content_type=a.content_type,
        file_size_bytes=a.file_size_bytes,
        uploader_type=a.uploader_type,
        uploader_name=name,
        uploaded_at=a.uploaded_at,
    )


def _audit(
    db: Session,
    request: Request,
    admin: AdminUser,
    action: str,
    ticket: Ticket,
    details: dict,
) -> None:
    db.add(
        AuditLog(
            admin_id=admin.id,
            action=action,
            entity_type="ticket_attachment",
            entity_id=ticket.ticket_number,
            details=details,
            ip_address=request.client.host if request.client else None,
            user_agent=(request.headers.get("user-agent") or "")[:500] or None,
        )
    )


# ---------- comments ----------


@router.get("/{ticket_number}/comments", response_model=list[AdminCommentPublic])
def list_comments(
    ticket_number: str,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    ticket = _get_ticket(db, ticket_number)

    comments = db.scalars(
        select(TicketComment)
        .where(TicketComment.ticket_id == ticket.id)
        .options(joinedload(TicketComment.admin), joinedload(TicketComment.employee))
        .order_by(TicketComment.created_at.asc(), TicketComment.id.asc())
    ).all()
    return [_comment_out(c) for c in comments]


@router.post(
    "/{ticket_number}/comments",
    response_model=AdminCommentPublic,
    status_code=status.HTTP_201_CREATED,
)
def add_comment(
    ticket_number: str,
    payload: CommentCreateRequest,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    ticket = _get_ticket(db, ticket_number)

    comment = TicketComment(
        ticket_id=ticket.id,
        author_type="Admin",
        employee_id=None,
        admin_id=admin.id,
        comment=payload.comment,
    )
    db.add(comment)
    db.commit()
    db.refresh(comment)
    return _comment_out(comment)


# ---------- attachments ----------


@router.get(
    "/{ticket_number}/attachments", response_model=list[AdminAttachmentPublic]
)
def list_attachments(
    ticket_number: str,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    ticket = _get_ticket(db, ticket_number)

    attachments = db.scalars(
        select(TicketAttachment)
        .where(TicketAttachment.ticket_id == ticket.id)
        .options(
            joinedload(TicketAttachment.admin),
            joinedload(TicketAttachment.employee),
        )
        .order_by(TicketAttachment.uploaded_at.asc(), TicketAttachment.id.asc())
    ).all()
    return [_attachment_out(a) for a in attachments]


@router.post(
    "/{ticket_number}/attachments",
    response_model=AdminAttachmentPublic,
    status_code=status.HTTP_201_CREATED,
)
def upload_attachment(
    ticket_number: str,
    request: Request,
    file: UploadFile = File(...),
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    ticket = _get_ticket(db, ticket_number)

    data = file.file.read(MAX_FILE_SIZE_BYTES + 1)
    try:
        display_name, ext, content_type = validate_upload(file.filename, data)
    except AttachmentError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail)

    relative_path = save_file(ticket.id, ext, data)
    try:
        attachment = TicketAttachment(
            ticket_id=ticket.id,
            original_filename=display_name,
            storage_path=relative_path,
            content_type=content_type,
            file_size_bytes=len(data),
            uploader_type="Admin",
            employee_id=None,
            admin_id=admin.id,
        )
        db.add(attachment)
        db.flush()

        _audit(
            db,
            request,
            admin,
            "attachment_uploaded",
            ticket,
            {
                "attachment_id": attachment.id,
                "filename": display_name,
                "size_bytes": len(data),
            },
        )
        db.commit()
    except Exception:
        db.rollback()
        remove_file(relative_path)
        raise

    db.refresh(attachment)
    return _attachment_out(attachment)


@router.get("/{ticket_number}/attachments/{attachment_id}/download")
def download_attachment(
    ticket_number: str,
    attachment_id: int,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    ticket = _get_ticket(db, ticket_number)
    attachment = _get_attachment(db, ticket, attachment_id)

    path = resolve_path(attachment.storage_path)
    if path is None:
        raise HTTPException(
            status_code=404, detail="The attachment file is missing on the server"
        )

    # filename= makes this a forced download (Content-Disposition: attachment)
    return FileResponse(
        path,
        media_type=attachment.content_type or "application/octet-stream",
        filename=attachment.original_filename,
        headers={"X-Content-Type-Options": "nosniff"},
    )


@router.delete(
    "/{ticket_number}/attachments/{attachment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_attachment(
    ticket_number: str,
    attachment_id: int,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    ticket = _get_ticket(db, ticket_number)
    attachment = _get_attachment(db, ticket, attachment_id)

    storage_path = attachment.storage_path
    details = {
        "attachment_id": attachment.id,
        "filename": attachment.original_filename,
        "size_bytes": attachment.file_size_bytes,
        "uploader_type": attachment.uploader_type,
    }

    db.delete(attachment)
    _audit(db, request, admin, "attachment_deleted", ticket, details)
    db.commit()

    # Database first; a leftover file is harmless, a dangling record is not
    remove_file(storage_path)
