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
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from attachment_service import (
    MAX_ATTACHMENTS_PER_TICKET,
    MAX_FILE_SIZE_BYTES,
    AttachmentError,
    remove_file,
    resolve_path,
    save_file,
    validate_upload,
)
from database import get_db
from models import (
    AuditLog,
    Employee,
    Ticket,
    TicketAttachment,
    TicketCategory,
    TicketComment,
    TicketHistory,
)
from employee_auth import get_current_employee
from schemas import (
    AttachmentPublic,
    CategoryPublic,
    CommentCreateRequest,
    CommentPublic,
    TicketCreated,
    TicketCreateRequest,
    TicketDetail,
    TicketHistoryEntry,
    TicketSummary,
)
from ticket_service import create_ticket

router = APIRouter(prefix="/api/employee", tags=["employee-portal"])

MAX_LISTED_TICKETS = 200

# History fields employees may see. Anything else (for example assignment)
# stays internal. Keep this in mind when admin history writing is built.
EMPLOYEE_VISIBLE_HISTORY_FIELDS = ("status", "priority")


def _get_owned_ticket(
    db: Session, employee: Employee, ticket_number: str
) -> Ticket:
    """Return the ticket if it belongs to this employee, otherwise 404."""
    ticket = db.scalar(
        select(Ticket)
        .where(
            Ticket.ticket_number == ticket_number.strip().upper(),
            Ticket.employee_id == employee.id,
        )
        .options(joinedload(Ticket.category))
    )
    if ticket is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found"
        )
    return ticket


@router.get("/categories", response_model=list[CategoryPublic])
def list_categories(
    employee: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
):
    return db.scalars(
        select(TicketCategory)
        .where(TicketCategory.is_active.is_(True))
        .order_by(TicketCategory.id)
    ).all()


@router.post(
    "/tickets", response_model=TicketCreated, status_code=status.HTTP_201_CREATED
)
def submit_ticket(
    payload: TicketCreateRequest,
    employee: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
):
    category = db.scalar(
        select(TicketCategory).where(
            TicketCategory.id == payload.category_id,
            TicketCategory.is_active.is_(True),
        )
    )
    if category is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid ticket category"
        )

    # One transaction: ticket + history, committed together
    ticket = create_ticket(
        db,
        employee=employee,
        category=category,
        subject=payload.subject,
        description=payload.description,
        requested_priority=payload.requested_priority,
    )
    db.commit()
    db.refresh(ticket)

    return TicketCreated(
        ticket_number=ticket.ticket_number,
        subject=ticket.subject,
        category_name=category.name,
        requested_priority=ticket.requested_priority,
        priority=ticket.priority,
        status=ticket.status,
        created_at=ticket.created_at,
        employee_id=employee.employee_id,
        employee_name=employee.full_name,
    )


@router.get("/tickets", response_model=list[TicketSummary])
def list_my_tickets(
    employee: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
):
    tickets = db.scalars(
        select(Ticket)
        .where(Ticket.employee_id == employee.id)
        .options(joinedload(Ticket.category))
        .order_by(Ticket.created_at.desc(), Ticket.id.desc())
        .limit(MAX_LISTED_TICKETS)
    ).all()

    return [
        TicketSummary(
            ticket_number=t.ticket_number,
            subject=t.subject,
            category_name=t.category.name,
            status=t.status,
            priority=t.priority,
            created_at=t.created_at,
            updated_at=t.updated_at,
        )
        for t in tickets
    ]

@router.get("/tickets/{ticket_number}", response_model=TicketDetail)
def get_my_ticket(
    ticket_number: str,
    employee: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
):
    # The ticket must belong to this employee; otherwise it is "not found"
    ticket = _get_owned_ticket(db, employee, ticket_number)

    history = db.scalars(
        select(TicketHistory)
        .where(
            TicketHistory.ticket_id == ticket.id,
            TicketHistory.field_name.in_(EMPLOYEE_VISIBLE_HISTORY_FIELDS),
        )
        .order_by(TicketHistory.created_at.asc(), TicketHistory.id.asc())
    ).all()

    return TicketDetail(
        ticket_number=ticket.ticket_number,
        subject=ticket.subject,
        description=ticket.description,
        category_name=ticket.category.name,
        requested_priority=ticket.requested_priority,
        priority=ticket.priority,
        status=ticket.status,
        resolution_notes=ticket.resolution_notes,
        due_at=ticket.due_at,
        created_at=ticket.created_at,
        updated_at=ticket.updated_at,
        resolved_at=ticket.resolved_at,
        closed_at=ticket.closed_at,
        employee_id=employee.employee_id,
        employee_name=employee.full_name,
        history=[TicketHistoryEntry.model_validate(h) for h in history],
    )

@router.get("/tickets/{ticket_number}/comments", response_model=list[CommentPublic])
def list_comments(
    ticket_number: str,
    employee: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
):
    ticket = _get_owned_ticket(db, employee, ticket_number)

    return db.scalars(
        select(TicketComment)
        .where(TicketComment.ticket_id == ticket.id)
        .order_by(TicketComment.created_at.asc(), TicketComment.id.asc())
    ).all()


@router.post(
    "/tickets/{ticket_number}/comments",
    response_model=CommentPublic,
    status_code=status.HTTP_201_CREATED,
)
def add_comment(
    ticket_number: str,
    payload: CommentCreateRequest,
    employee: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
):
    ticket = _get_owned_ticket(db, employee, ticket_number)

    comment = TicketComment(
        ticket_id=ticket.id,
        author_type="Employee",
        employee_id=employee.id,
        admin_id=None,
        comment=payload.comment,
    )
    db.add(comment)
    db.commit()
    db.refresh(comment)
    return comment

@router.get(
    "/tickets/{ticket_number}/attachments", response_model=list[AttachmentPublic]
)
def list_attachments(
    ticket_number: str,
    employee: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
):
    ticket = _get_owned_ticket(db, employee, ticket_number)

    return db.scalars(
        select(TicketAttachment)
        .where(TicketAttachment.ticket_id == ticket.id)
        .order_by(TicketAttachment.uploaded_at.asc(), TicketAttachment.id.asc())
    ).all()


@router.post(
    "/tickets/{ticket_number}/attachments",
    response_model=AttachmentPublic,
    status_code=status.HTTP_201_CREATED,
)
def upload_attachment(
    ticket_number: str,
    request: Request,
    file: UploadFile = File(...),
    employee: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
):
    ticket = _get_owned_ticket(db, employee, ticket_number)

    # Serialise uploads to the same ticket so the per-ticket limit holds
    db.execute(select(Ticket.id).where(Ticket.id == ticket.id).with_for_update())

    # The limit counts only files uploaded by the employee, not IT's files
    existing = db.scalar(
        select(func.count())
        .select_from(TicketAttachment)
        .where(
            TicketAttachment.ticket_id == ticket.id,
            TicketAttachment.uploader_type == "Employee",
        )
    )
    if existing >= MAX_ATTACHMENTS_PER_TICKET:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"You can upload at most {MAX_ATTACHMENTS_PER_TICKET} files to a ticket",
        )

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
            uploader_type="Employee",
            employee_id=employee.id,
            admin_id=None,
        )
        db.add(attachment)
        db.flush()

        db.add(
            AuditLog(
                admin_id=None,
                action="attachment_uploaded",
                entity_type="ticket_attachment",
                entity_id=ticket.ticket_number,
                details={
                    "attachment_id": attachment.id,
                    "filename": display_name,
                    "size_bytes": len(data),
                    "employee_id": employee.employee_id,
                },
                ip_address=request.client.host if request.client else None,
                user_agent=(request.headers.get("user-agent") or "")[:500] or None,
            )
        )
        db.commit()
    except Exception:
        db.rollback()
        remove_file(relative_path)
        raise

    db.refresh(attachment)
    return attachment


@router.get("/tickets/{ticket_number}/attachments/{attachment_id}/download")
def download_attachment(
    ticket_number: str,
    attachment_id: int,
    employee: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
):
    ticket = _get_owned_ticket(db, employee, ticket_number)

    attachment = db.scalar(
        select(TicketAttachment).where(
            TicketAttachment.id == attachment_id,
            TicketAttachment.ticket_id == ticket.id,
        )
    )
    if attachment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Attachment not found"
        )

    path = resolve_path(attachment.storage_path)
    if path is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="The attachment file is missing on the server",
        )

    # filename= makes this a forced download (Content-Disposition: attachment)
    return FileResponse(
        path,
        media_type=attachment.content_type or "application/octet-stream",
        filename=attachment.original_filename,
        headers={"X-Content-Type-Options": "nosniff"},
    )

@router.delete(
    "/tickets/{ticket_number}/attachments/{attachment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_attachment(
    ticket_number: str,
    attachment_id: int,
    request: Request,
    employee: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
):
    ticket = _get_owned_ticket(db, employee, ticket_number)

    attachment = db.scalar(
        select(TicketAttachment).where(
            TicketAttachment.id == attachment_id,
            TicketAttachment.ticket_id == ticket.id,
        )
    )
    if attachment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Attachment not found"
        )

    if attachment.uploader_type != "Employee" or attachment.employee_id != employee.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only delete attachments you uploaded",
        )

    if ticket.status == "Closed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Attachments cannot be deleted from a closed ticket",
        )

    storage_path = attachment.storage_path
    details = {
        "attachment_id": attachment.id,
        "filename": attachment.original_filename,
        "size_bytes": attachment.file_size_bytes,
        "employee_id": employee.employee_id,
    }

    db.delete(attachment)
    db.add(
        AuditLog(
            admin_id=None,
            action="attachment_deleted",
            entity_type="ticket_attachment",
            entity_id=ticket.ticket_number,
            details=details,
            ip_address=request.client.host if request.client else None,
            user_agent=(request.headers.get("user-agent") or "")[:500] or None,
        )
    )
    db.commit()

    # The database is updated first; if removing the file fails, an unused
    # file is left behind rather than a record pointing at a missing file
    remove_file(storage_path)