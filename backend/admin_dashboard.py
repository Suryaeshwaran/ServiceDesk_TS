from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from admin_auth import ROLE_ADMINISTRATOR, require_roles
from database import get_db
from models import AdminUser, Ticket, TicketCategory
from schemas import (
    AdminLookups,
    CategoryStat,
    DailyCount,
    DashboardStatistics,
    DashboardSummary,
    LookupAdmin,
    LookupCategory,
    OldestTicket,
    WorkloadStat,
)
from ticket_rules import ACTIVE_STATUSES, PRIORITIES, STATUSES
from ticket_service import APP_TIMEZONE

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

@router.get("/dashboard/statistics", response_model=DashboardStatistics)
def dashboard_statistics(
    days: int = Query(30, ge=1, le=366),
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    tz = ZoneInfo(APP_TIMEZONE)
    today = datetime.now(tz).date()
    start_date = today - timedelta(days=days - 1)
    start = datetime.combine(start_date, time.min, tzinfo=tz)

    # Per-day counts are worked out here, in the company's timezone, because
    # the volume is small and it avoids timezone quirks in SQL.
    created_by_day = {start_date + timedelta(days=i): 0 for i in range(days)}
    resolved_by_day = dict(created_by_day)

    for created_at in db.scalars(
        select(Ticket.created_at).where(Ticket.created_at >= start)
    ).all():
        day = created_at.astimezone(tz).date()
        if day in created_by_day:
            created_by_day[day] += 1

    durations: list[float] = []
    for created_at, resolved_at in db.execute(
        select(Ticket.created_at, Ticket.resolved_at).where(
            Ticket.resolved_at.is_not(None), Ticket.resolved_at >= start
        )
    ).all():
        day = resolved_at.astimezone(tz).date()
        if day in resolved_by_day:
            resolved_by_day[day] += 1
        durations.append(max((resolved_at - created_at).total_seconds(), 0.0))

    avg_seconds = sum(durations) / len(durations) if durations else None

    active = Ticket.status.in_(ACTIVE_STATUSES)

    # Tickets by category: created in the period, and active right now
    created_per_category = dict(
        db.execute(
            select(Ticket.category_id, func.count())
            .where(Ticket.created_at >= start)
            .group_by(Ticket.category_id)
        ).all()
    )
    active_per_category = dict(
        db.execute(
            select(Ticket.category_id, func.count())
            .where(active)
            .group_by(Ticket.category_id)
        ).all()
    )
    by_category = []
    for c in db.scalars(select(TicketCategory).order_by(TicketCategory.id)).all():
        created = created_per_category.get(c.id, 0)
        active_now = active_per_category.get(c.id, 0)
        if c.is_active or created or active_now:
            by_category.append(
                CategoryStat(
                    category_id=c.id,
                    name=c.name,
                    is_active=c.is_active,
                    created=created,
                    active=active_now,
                )
            )
    by_category.sort(key=lambda s: (-s.created, -s.active, s.name))

    # Active tickets per administrator (the key None means unassigned)
    active_per_admin = dict(
        db.execute(
            select(Ticket.assigned_to, func.count()).where(active).group_by(Ticket.assigned_to)
        ).all()
    )
    workload = []
    for a in db.scalars(select(AdminUser).order_by(AdminUser.full_name, AdminUser.id)).all():
        count = active_per_admin.get(a.id, 0)
        if a.is_active or count:
            workload.append(
                WorkloadStat(
                    admin_id=a.id,
                    name=a.full_name,
                    is_active=a.is_active,
                    active_tickets=count,
                )
            )
    workload.append(
        WorkloadStat(
            admin_id=None,
            name="Unassigned",
            is_active=True,
            active_tickets=active_per_admin.get(None, 0),
        )
    )
    workload.sort(key=lambda s: (-s.active_tickets, s.name))

    oldest = db.scalars(
        select(Ticket)
        .where(active)
        .options(joinedload(Ticket.assigned_admin))
        .order_by(Ticket.created_at.asc(), Ticket.id.asc())
        .limit(5)
    ).all()

    return DashboardStatistics(
        days=days,
        start_date=start_date,
        end_date=today,
        created_total=sum(created_by_day.values()),
        resolved_total=sum(resolved_by_day.values()),
        avg_resolution_seconds=avg_seconds,
        daily=[
            DailyCount(day=d, created=created_by_day[d], resolved=resolved_by_day[d])
            for d in sorted(created_by_day)
        ],
        by_category=by_category,
        workload=workload,
        oldest_active=[
            OldestTicket(
                ticket_number=t.ticket_number,
                subject=t.subject,
                status=t.status,
                priority=t.priority,
                assigned_admin_name=(
                    t.assigned_admin.full_name if t.assigned_admin else None
                ),
                created_at=t.created_at,
            )
            for t in oldest
        ],
    )