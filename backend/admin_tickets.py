from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, contains_eager, joinedload

from admin_auth import ROLE_ADMINISTRATOR, require_roles
from database import get_db
from models import AdminUser, AuditLog, Employee, Ticket, TicketHistory
from schemas import (
    AdminHistoryEntry,
    AdminTicketDetail,
    AdminTicketPage,
    AdminTicketSummary,
    AssignRequest,
    Priority,
    PriorityUpdateRequest,
    Status,
    StatusUpdateRequest,
)
from ticket_rules import ACTIVE_STATUSES, ALLOWED_STATUS_TRANSITIONS

router = APIRouter(prefix="/api/admin/tickets", tags=["admin-tickets"])


# ---------- helpers ----------


def _label(admin: AdminUser | None) -> str | None:
    return f"{admin.full_name} ({admin.admin_id})" if admin else None


def _lock_ticket(db: Session, ticket_number: str) -> Ticket:
    """Load a ticket and lock its row until the transaction ends."""
    ticket = db.scalar(
        select(Ticket)
        .where(Ticket.ticket_number == ticket_number.strip().upper())
        .with_for_update()
    )
    if ticket is None:
        raise HTTPException(status_code=404, detail="Ticket not found")
    return ticket


def _add_history(
    db: Session,
    ticket: Ticket,
    admin: AdminUser,
    action: str,
    field_name: str,
    old_value: str | None,
    new_value: str | None,
) -> None:
    db.add(
        TicketHistory(
            ticket_id=ticket.id,
            action=action,
            field_name=field_name,
            old_value=old_value,
            new_value=new_value,
            actor_type="Admin",
            admin_id=admin.id,
        )
    )


def _add_audit(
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
            entity_type="ticket",
            entity_id=ticket.ticket_number,
            details=details,
            ip_address=request.client.host if request.client else None,
            user_agent=(request.headers.get("user-agent") or "")[:500] or None,
        )
    )


def _build_detail(db: Session, ticket_number: str) -> AdminTicketDetail:
    ticket = db.scalar(
        select(Ticket)
        .where(Ticket.ticket_number == ticket_number.strip().upper())
        .options(
            joinedload(Ticket.category),
            joinedload(Ticket.employee),
            joinedload(Ticket.assigned_admin),
        )
        .execution_options(populate_existing=True)
    )
    if ticket is None:
        raise HTTPException(status_code=404, detail="Ticket not found")

    history = db.scalars(
        select(TicketHistory)
        .where(TicketHistory.ticket_id == ticket.id)
        .options(
            joinedload(TicketHistory.admin),
            joinedload(TicketHistory.employee),
        )
        .order_by(TicketHistory.created_at.asc(), TicketHistory.id.asc())
    ).all()

    def actor_name(entry: TicketHistory) -> str | None:
        if entry.actor_type == "Admin" and entry.admin:
            return entry.admin.full_name
        if entry.actor_type == "Employee" and entry.employee:
            return entry.employee.full_name
        return None

    return AdminTicketDetail(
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
        employee_id=ticket.employee.employee_id,
        employee_name=ticket.employee.full_name,
        assigned_admin_id=ticket.assigned_to,
        assigned_admin_name=(
            ticket.assigned_admin.full_name if ticket.assigned_admin else None
        ),
        allowed_next_statuses=list(ALLOWED_STATUS_TRANSITIONS.get(ticket.status, ())),
        history=[
            AdminHistoryEntry(
                action=h.action,
                field_name=h.field_name,
                old_value=h.old_value,
                new_value=h.new_value,
                actor_type=h.actor_type,
                actor_name=actor_name(h),
                created_at=h.created_at,
            )
            for h in history
        ],
    )

def ticket_filter_conditions(
    admin: AdminUser,
    status_filter: str | None,
    priority: str | None,
    category_id: int | None,
    assignee: str | None,
    q: str | None,
) -> list:
    """Filter conditions shared by the ticket list and the ticket export.
    The query must join Employee, because the search uses its columns."""
    conditions = []

    if status_filter == "Active":
        conditions.append(Ticket.status.in_(ACTIVE_STATUSES))
    elif status_filter:
        conditions.append(Ticket.status == status_filter)
    if priority:
        conditions.append(Ticket.priority == priority)
    if category_id:
        conditions.append(Ticket.category_id == category_id)

    # assignee: "me", "unassigned", "any"/omitted, or a specific admin's id
    if assignee == "me":
        conditions.append(Ticket.assigned_to == admin.id)
    elif assignee == "unassigned":
        conditions.append(Ticket.assigned_to.is_(None))
    elif assignee is not None and assignee != "any":
        if not assignee.isdigit():
            raise HTTPException(status_code=422, detail="Invalid assignee filter")
        conditions.append(Ticket.assigned_to == int(assignee))

    term = (q or "").strip()
    if term:
        # autoescape makes % and _ in the search text match literally
        conditions.append(
            or_(
                Ticket.ticket_number.icontains(term, autoescape=True),
                Ticket.subject.icontains(term, autoescape=True),
                Employee.employee_id.icontains(term, autoescape=True),
                Employee.full_name.icontains(term, autoescape=True),
            )
        )

    return conditions

# ---------- read endpoints ----------


@router.get("", response_model=AdminTicketPage)
def list_tickets(
    status_filter: Status | Literal["Active"] | None = Query(None, alias="status"),
    priority: Priority | None = None,
    category_id: int | None = Query(None, gt=0),
    assignee: str | None = Query(None, max_length=20),
    q: str | None = Query(None, max_length=100),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    conditions = ticket_filter_conditions(
        admin, status_filter, priority, category_id, assignee, q
    )

    join_employee = Ticket.employee_id == Employee.id

    total = db.scalar(
        select(func.count())
        .select_from(Ticket)
        .join(Employee, join_employee)
        .where(*conditions)
    )

    tickets = db.scalars(
        select(Ticket)
        .join(Employee, join_employee)
        .where(*conditions)
        .options(
            contains_eager(Ticket.employee),
            joinedload(Ticket.category),
            joinedload(Ticket.assigned_admin),
        )
        .order_by(Ticket.created_at.desc(), Ticket.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    return AdminTicketPage(
        items=[
            AdminTicketSummary(
                ticket_number=t.ticket_number,
                subject=t.subject,
                category_name=t.category.name,
                status=t.status,
                priority=t.priority,
                requested_priority=t.requested_priority,
                employee_id=t.employee.employee_id,
                employee_name=t.employee.full_name,
                assigned_admin_id=t.assigned_to,
                assigned_admin_name=(
                    t.assigned_admin.full_name if t.assigned_admin else None
                ),
                created_at=t.created_at,
                updated_at=t.updated_at,
            )
            for t in tickets
        ],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/{ticket_number}", response_model=AdminTicketDetail)
def get_ticket(
    ticket_number: str,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    return _build_detail(db, ticket_number)


# ---------- update endpoints ----------


@router.patch("/{ticket_number}/assignment", response_model=AdminTicketDetail)
def assign_ticket(
    ticket_number: str,
    payload: AssignRequest,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    ticket = _lock_ticket(db, ticket_number)
    if ticket.status == "Closed":
        raise HTTPException(status_code=409, detail="Closed tickets cannot be changed")

    new_admin = None
    if payload.assigned_admin_id is not None:
        new_admin = db.scalar(
            select(AdminUser).where(
                AdminUser.id == payload.assigned_admin_id,
                AdminUser.is_active.is_(True),
            )
        )
        if new_admin is None:
            raise HTTPException(status_code=400, detail="Invalid administrator")

    old_admin = db.get(AdminUser, ticket.assigned_to) if ticket.assigned_to else None

    if (old_admin.id if old_admin else None) == (new_admin.id if new_admin else None):
        return _build_detail(db, ticket_number)  # nothing to change

    ticket.assigned_to = new_admin.id if new_admin else None

    if new_admin is None:
        action = "unassigned"
    elif old_admin is None:
        action = "assigned"
    else:
        action = "reassigned"

    _add_history(db, ticket, admin, action, "assigned_to", _label(old_admin), _label(new_admin))
    _add_audit(
        db, request, admin, "ticket_assigned", ticket,
        {"from": _label(old_admin), "to": _label(new_admin)},
    )
    db.commit()
    return _build_detail(db, ticket_number)


@router.patch("/{ticket_number}/priority", response_model=AdminTicketDetail)
def change_priority(
    ticket_number: str,
    payload: PriorityUpdateRequest,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    ticket = _lock_ticket(db, ticket_number)
    if ticket.status == "Closed":
        raise HTTPException(status_code=409, detail="Closed tickets cannot be changed")

    old_priority = ticket.priority
    if old_priority == payload.priority:
        return _build_detail(db, ticket_number)  # nothing to change

    ticket.priority = payload.priority
    _add_history(
        db, ticket, admin, "priority_changed", "priority", old_priority, payload.priority
    )
    _add_audit(
        db, request, admin, "ticket_priority_changed", ticket,
        {"from": old_priority, "to": payload.priority},
    )
    db.commit()
    return _build_detail(db, ticket_number)


@router.patch("/{ticket_number}/status", response_model=AdminTicketDetail)
def change_status(
    ticket_number: str,
    payload: StatusUpdateRequest,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    ticket = _lock_ticket(db, ticket_number)

    old_status = ticket.status
    new_status = payload.status

    if new_status not in ALLOWED_STATUS_TRANSITIONS.get(old_status, ()):
        raise HTTPException(
            status_code=409,
            detail=f"Cannot change status from {old_status} to {new_status}",
        )

    notes = (payload.resolution_notes or "").strip()
    if new_status == "Resolved":
        if not notes:
            raise HTTPException(
                status_code=422,
                detail="Resolution notes are required to resolve a ticket",
            )
    elif notes:
        raise HTTPException(
            status_code=422,
            detail="Resolution notes can only be set when resolving a ticket",
        )

    now = datetime.now(timezone.utc)
    ticket.status = new_status

    if new_status == "Resolved":
        ticket.resolution_notes = notes
        ticket.resolved_at = now
        ticket.closed_at = None
        action = "resolved"
    elif new_status == "Closed":
        ticket.closed_at = now
        action = "closed"
    elif old_status == "Resolved":
        # Reopened: the earlier notes stay in the history only
        ticket.resolution_notes = None
        ticket.resolved_at = None
        ticket.closed_at = None
        action = "reopened"
    else:
        action = "status_changed"

    _add_history(db, ticket, admin, action, "status", old_status, new_status)
    if new_status == "Resolved":
        _add_history(
            db, ticket, admin, "resolution_recorded", "resolution_notes", None, notes
        )

    _add_audit(
        db, request, admin, "ticket_status_changed", ticket,
        {"from": old_status, "to": new_status},
    )
    db.commit()
    return _build_detail(db, ticket_number)