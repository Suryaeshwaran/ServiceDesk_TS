from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import distinct, func, or_, select
from sqlalchemy.orm import Session, joinedload

from admin_auth import ROLE_ADMINISTRATOR, require_roles
from database import get_db
from models import AdminUser, AuditLog
from schemas import AuditFilterOptions, AuditLogEntry, AuditLogPage
from ticket_service import APP_TIMEZONE

# Read-only on purpose: audit records are never edited or deleted through the app
router = APIRouter(prefix="/api/admin/audit", tags=["admin-audit"])


def _actor_label(entry: AuditLog) -> str | None:
    if entry.admin:
        return f"{entry.admin.full_name} ({entry.admin.admin_id})"

    details = entry.details if isinstance(entry.details, dict) else {}
    employee_id = details.get("employee_id")
    if employee_id:
        return f"Employee {employee_id}"
    if entry.entity_type == "employee" and entry.entity_id:
        return f"Employee {entry.entity_id}"
    if entry.entity_type == "admin_user" and entry.entity_id:
        return f"Not signed in (ID tried: {entry.entity_id})"
    return None


@router.get("", response_model=AuditLogPage)
def list_audit_logs(
    action: str | None = Query(None, max_length=100),
    entity_type: str | None = Query(None, max_length=100),
    admin_id: int | None = Query(None, gt=0),
    q: str | None = Query(None, max_length=100),
    date_from: date | None = None,
    date_to: date | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=100),
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    conditions = []

    if action:
        conditions.append(AuditLog.action == action)
    if entity_type:
        conditions.append(AuditLog.entity_type == entity_type)
    if admin_id:
        conditions.append(AuditLog.admin_id == admin_id)

    term = (q or "").strip()
    if term:
        # autoescape makes % and _ in the search text match literally
        conditions.append(
            or_(
                AuditLog.entity_id.icontains(term, autoescape=True),
                AuditLog.ip_address.icontains(term, autoescape=True),
            )
        )

    if date_from and date_to and date_from > date_to:
        raise HTTPException(
            status_code=422, detail="The start date must not be after the end date"
        )

    # Dates are days in the company's timezone; the end date is inclusive
    tz = ZoneInfo(APP_TIMEZONE)
    try:
        if date_from:
            conditions.append(
                AuditLog.created_at >= datetime.combine(date_from, time.min, tzinfo=tz)
            )
        if date_to:
            conditions.append(
                AuditLog.created_at
                < datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=tz)
            )
    except OverflowError:
        raise HTTPException(status_code=422, detail="Invalid date")

    total = db.scalar(select(func.count()).select_from(AuditLog).where(*conditions))

    rows = db.scalars(
        select(AuditLog)
        .where(*conditions)
        .options(joinedload(AuditLog.admin))
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    return AuditLogPage(
        items=[
            AuditLogEntry(
                id=e.id,
                created_at=e.created_at,
                action=e.action,
                entity_type=e.entity_type,
                entity_id=e.entity_id,
                admin_id=e.admin_id,
                actor=_actor_label(e),
                details=e.details if isinstance(e.details, dict) else None,
                ip_address=e.ip_address,
                user_agent=e.user_agent,
            )
            for e in rows
        ],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/filters", response_model=AuditFilterOptions)
def filter_options(
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    actions = db.scalars(
        select(distinct(AuditLog.action)).order_by(AuditLog.action)
    ).all()
    entity_types = db.scalars(
        select(distinct(AuditLog.entity_type)).order_by(AuditLog.entity_type)
    ).all()
    return AuditFilterOptions(actions=list(actions), entity_types=list(entity_types))
