from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from database import get_db
from models import AuditLog, Employee, Ticket, TicketCategory, TicketComment, TicketHistory
from schemas import (
    CategoryPublic,
    CommentCreateRequest,
    CommentPublic,
    EmployeeCorrectNameRequest,
    EmployeeIdentifyRequest,
    EmployeeIdentifyResponse,
    EmployeePublic,
    TicketCreated,
    TicketCreateRequest,
    TicketDetail,
    TicketHistoryEntry,
    TicketSummary,
)
from ticket_service import create_ticket, get_or_create_employee

router = APIRouter(prefix="/api/employee", tags=["employee-portal"])

MAX_LISTED_TICKETS = 200

# History fields employees may see. Anything else (for example assignment)
# stays internal. Keep this in mind when admin history writing is built.
EMPLOYEE_VISIBLE_HISTORY_FIELDS = ("status", "priority")


def get_employee_id(
    x_employee_id: str = Header(..., max_length=50),
) -> str:
    """Employee ID from the request header, normalised like everywhere else.

    This is identification only, not authentication.
    """
    employee_id = x_employee_id.strip().upper()
    if not employee_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Employee ID is required",
        )
    return employee_id


def _get_owned_ticket(
    db: Session, employee_id: str, ticket_number: str
) -> tuple[Employee, Ticket]:
    """Return the employee and ticket, or 404 if the ticket is not theirs."""
    not_found = HTTPException(
        status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found"
    )

    employee = db.scalar(select(Employee).where(Employee.employee_id == employee_id))
    if employee is None:
        raise not_found

    ticket = db.scalar(
        select(Ticket)
        .where(
            Ticket.ticket_number == ticket_number.strip().upper(),
            Ticket.employee_id == employee.id,
        )
        .options(joinedload(Ticket.category))
    )
    if ticket is None:
        raise not_found

    return employee, ticket

def _normalise(name: str) -> str:
    return " ".join(name.split()).casefold()


@router.post("/identify", response_model=EmployeeIdentifyResponse)
def identify(payload: EmployeeIdentifyRequest, db: Session = Depends(get_db)):
    """Look up an employee by Employee ID only. Read-only: creates nothing."""
    employee = db.scalar(
        select(Employee).where(Employee.employee_id == payload.employee_id)
    )

    if employee is None:
        return EmployeeIdentifyResponse(
            is_existing=False,
            employee_id=payload.employee_id,
            full_name=payload.full_name,
            name_mismatch=False,
        )

    return EmployeeIdentifyResponse(
        is_existing=True,
        employee_id=employee.employee_id,
        full_name=employee.full_name,
        name_mismatch=_normalise(employee.full_name) != _normalise(payload.full_name),
    )


@router.post("/correct-name", response_model=EmployeePublic)
def correct_name(
    payload: EmployeeCorrectNameRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Explicit, audited correction of a stored employee name."""
    employee = db.scalar(
        select(Employee).where(Employee.employee_id == payload.employee_id)
    )
    if employee is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Employee not found"
        )

    if employee.full_name != payload.full_name:
        old_name = employee.full_name
        employee.full_name = payload.full_name
        db.add(
            AuditLog(
                admin_id=None,
                action="employee_name_corrected",
                entity_type="employee",
                entity_id=employee.employee_id,
                details={"old_name": old_name, "new_name": payload.full_name},
                ip_address=request.client.host if request.client else None,
                user_agent=(request.headers.get("user-agent") or "")[:500] or None,
            )
        )
        db.commit()

    return employee


@router.get("/categories", response_model=list[CategoryPublic])
def list_categories(db: Session = Depends(get_db)):
    return db.scalars(
        select(TicketCategory)
        .where(TicketCategory.is_active.is_(True))
        .order_by(TicketCategory.id)
    ).all()


@router.post(
    "/tickets", response_model=TicketCreated, status_code=status.HTTP_201_CREATED
)
def submit_ticket(payload: TicketCreateRequest, db: Session = Depends(get_db)):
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

    # One transaction: employee (if new) + ticket + history, committed together
    employee = get_or_create_employee(db, payload.employee_id, payload.full_name)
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
    employee_id: str = Depends(get_employee_id),
    db: Session = Depends(get_db),
):
    employee = db.scalar(select(Employee).where(Employee.employee_id == employee_id))
    if employee is None:
        # Identified but has not submitted a ticket yet
        return []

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
    employee_id: str = Depends(get_employee_id),
    db: Session = Depends(get_db),
):
    not_found = HTTPException(
        status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found"
    )

    employee = db.scalar(select(Employee).where(Employee.employee_id == employee_id))
    if employee is None:
        raise not_found

    # The ticket must belong to this employee; otherwise it is "not found"
    ticket = db.scalar(
        select(Ticket)
        .where(
            Ticket.ticket_number == ticket_number.strip().upper(),
            Ticket.employee_id == employee.id,
        )
        .options(joinedload(Ticket.category))
    )
    if ticket is None:
        raise not_found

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
    employee_id: str = Depends(get_employee_id),
    db: Session = Depends(get_db),
):
    _, ticket = _get_owned_ticket(db, employee_id, ticket_number)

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
    employee_id: str = Depends(get_employee_id),
    db: Session = Depends(get_db),
):
    employee, ticket = _get_owned_ticket(db, employee_id, ticket_number)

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