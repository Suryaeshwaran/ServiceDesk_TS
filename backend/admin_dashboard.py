from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from admin_auth import ROLE_ADMINISTRATOR, require_roles
from database import get_db
from models import AdminUser, Ticket, TicketCategory
from schemas import AdminLookups, DashboardSummary, LookupAdmin, LookupCategory
from ticket_rules import ACTIVE_STATUSES, PRIORITIES, STATUSES

router = APIRouter(prefix="/api/admin", tags=["admin-dashboard"])


@router.get("/dashboard", response_model=DashboardSummary)
def dashboard(
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    by_status = {s: 0 for s in STATUSES}
    for status_value, count in db.execute(
        select(Ticket.status, func.count()).group_by(Ticket.status)
    ).all():
        by_status[status_value] = count

    active = Ticket.status.in_(ACTIVE_STATUSES)

    active_by_priority = {p: 0 for p in PRIORITIES}
    for priority_value, count in db.execute(
        select(Ticket.priority, func.count()).where(active).group_by(Ticket.priority)
    ).all():
        active_by_priority[priority_value] = count

    unassigned = db.scalar(
        select(func.count()).select_from(Ticket).where(active, Ticket.assigned_to.is_(None))
    )
    assigned_to_me = db.scalar(
        select(func.count()).select_from(Ticket).where(active, Ticket.assigned_to == admin.id)
    )

    return DashboardSummary(
        total=sum(by_status.values()),
        by_status=by_status,
        active_by_priority=active_by_priority,
        unassigned=unassigned,
        assigned_to_me=assigned_to_me,
    )


@router.get("/lookups", response_model=AdminLookups)
def lookups(
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    categories = db.scalars(select(TicketCategory).order_by(TicketCategory.id)).all()
    admins = db.scalars(select(AdminUser).order_by(AdminUser.full_name, AdminUser.id)).all()

    return AdminLookups(
        categories=[
            LookupCategory(id=c.id, name=c.name, is_active=c.is_active)
            for c in categories
        ],
        admins=[
            LookupAdmin(
                id=a.id, admin_id=a.admin_id, full_name=a.full_name, is_active=a.is_active
            )
            for a in admins
        ],
    )
