import csv
import io
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import extract, func, select
from sqlalchemy.orm import Session

from admin_auth import ROLE_ADMINISTRATOR, require_roles
from database import get_db
from models import AdminUser, AuditLog, Ticket, TicketCategory
from schemas import SummaryReport, SummaryRow, WorkloadReport, WorkloadRow
from ticket_rules import ACTIVE_STATUSES, PRIORITIES, STATUSES
from ticket_service import APP_TIMEZONE

router = APIRouter(prefix="/api/admin/reports", tags=["admin-reports"])

MAX_RANGE_DAYS = 366


# ---------- shared: date range ----------


@dataclass
class ReportRange:
    date_from: date
    date_to: date
    start: datetime  # inclusive, company timezone
    end: datetime  # exclusive: midnight after date_to

    @property
    def days(self) -> int:
        return (self.date_to - self.date_from).days + 1


def get_range(
    date_from: date | None = Query(None),
    date_to: date | None = Query(None),
) -> ReportRange:
    """Dates are whole days in the company timezone; the end date is inclusive.
    Without dates, the range is the last 30 days ending today."""
    tz = ZoneInfo(APP_TIMEZONE)

    try:
        if date_to is None:
            date_to = datetime.now(tz).date()
        if date_from is None:
            date_from = date_to - timedelta(days=29)

        if date_from > date_to:
            raise HTTPException(
                status_code=422, detail="The start date must not be after the end date"
            )
        if (date_to - date_from).days + 1 > MAX_RANGE_DAYS:
            raise HTTPException(
                status_code=422,
                detail=f"The date range can be at most {MAX_RANGE_DAYS} days",
            )

        start = datetime.combine(date_from, time.min, tzinfo=tz)
        end = datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=tz)
    except OverflowError:
        raise HTTPException(status_code=422, detail="Invalid date")

    return ReportRange(date_from=date_from, date_to=date_to, start=start, end=end)


# ---------- shared: CSV and audit ----------


def _safe_cell(value):
    """Stop spreadsheet formulas: text starting with = + - @ tab or CR gets a leading '."""
    if value is None:
        return ""
    if isinstance(value, (int, float)):
        return value
    text = str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


def _csv_response(filename: str, header: list[str], rows: list[list]) -> Response:
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\r\n")
    writer.writerow(header)
    for row in rows:
        writer.writerow([_safe_cell(v) for v in row])

    # The byte-order mark makes Excel read the file as UTF-8
    return Response(
        content="\ufeff" + buffer.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Content-Type-Options": "nosniff",
        },
    )


def _audit_export(
    db: Session,
    request: Request,
    admin: AdminUser,
    report: str,
    r: ReportRange,
    rows: int,
) -> None:
    db.add(
        AuditLog(
            admin_id=admin.id,
            action="report_exported",
            entity_type="report",
            entity_id=report,
            details={
                "date_from": r.date_from.isoformat(),
                "date_to": r.date_to.isoformat(),
                "rows": rows,
            },
            ip_address=request.client.host if request.client else None,
            user_agent=(request.headers.get("user-agent") or "")[:500] or None,
        )
    )
    db.commit()


def _hours(seconds: float | None):
    return "" if seconds is None else round(seconds / 3600, 1)


def _seconds(value) -> float | None:
    return None if value is None else float(value)


def _aggregates(r: ReportRange):
    in_created = (Ticket.created_at >= r.start, Ticket.created_at < r.end)
    in_resolved = (Ticket.resolved_at >= r.start, Ticket.resolved_at < r.end)

    created = func.count(Ticket.id).filter(*in_created)
    resolved = func.count(Ticket.id).filter(*in_resolved)
    active_now = func.count(Ticket.id).filter(Ticket.status.in_(ACTIVE_STATUSES))
    avg_seconds = func.avg(
        extract("epoch", Ticket.resolved_at - Ticket.created_at)
    ).filter(*in_resolved)
    return created, resolved, active_now, avg_seconds


# ---------- summary ----------


def _build_summary(db: Session, r: ReportRange) -> SummaryReport:
    created, resolved, active_now, avg_seconds = _aggregates(r)

    def grouped(column) -> dict:
        rows = db.execute(
            select(column, created, resolved, active_now, avg_seconds).group_by(column)
        ).all()
        return {k: (c, res, act, _seconds(a)) for k, c, res, act, a in rows}

    def row(group: str, name: str, data) -> SummaryRow:
        c, res, act, a = data or (0, 0, 0, None)
        return SummaryRow(
            group=group,
            name=name,
            created=c,
            resolved=res,
            active_now=act,
            avg_resolution_seconds=a,
        )

    by_category = []
    category_data = grouped(Ticket.category_id)
    for cat in db.scalars(select(TicketCategory).order_by(TicketCategory.id)).all():
        item = row("Category", cat.name, category_data.get(cat.id))
        if cat.is_active or item.created or item.resolved or item.active_now:
            by_category.append(item)
    by_category.sort(key=lambda s: (-s.created, -s.resolved, s.name))

    priority_data = grouped(Ticket.priority)
    by_priority = [row("Priority", p, priority_data.get(p)) for p in reversed(PRIORITIES)]

    status_data = grouped(Ticket.status)
    by_status = [row("Status", s, status_data.get(s)) for s in STATUSES]

    total_created, total_resolved, total_avg = db.execute(
        select(created, resolved, avg_seconds)
    ).one()

    return SummaryReport(
        date_from=r.date_from,
        date_to=r.date_to,
        days=r.days,
        created_total=total_created,
        resolved_total=total_resolved,
        avg_resolution_seconds=_seconds(total_avg),
        by_category=by_category,
        by_priority=by_priority,
        by_status=by_status,
    )


@router.get("/summary", response_model=SummaryReport)
def summary(
    r: ReportRange = Depends(get_range),
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    return _build_summary(db, r)


@router.get("/summary.csv")
def summary_csv(
    request: Request,
    r: ReportRange = Depends(get_range),
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    report = _build_summary(db, r)

    rows = [
        [s.group, s.name, s.created, s.resolved, s.active_now,
         _hours(s.avg_resolution_seconds)]
        for section in (report.by_category, report.by_priority, report.by_status)
        for s in section
    ]
    _audit_export(db, request, admin, "summary", r, len(rows))

    return _csv_response(
        f"summary_{r.date_from}_to_{r.date_to}.csv",
        ["Group", "Name", "Created", "Resolved", "Active now", "Average hours to resolve"],
        rows,
    )


# ---------- administrator workload ----------


def _build_workload(db: Session, r: ReportRange) -> WorkloadReport:
    _, resolved, active_now, avg_seconds = _aggregates(r)

    data = {
        key: (act, res, _seconds(a))
        for key, act, res, a in db.execute(
            select(Ticket.assigned_to, active_now, resolved, avg_seconds).group_by(
                Ticket.assigned_to
            )
        ).all()
    }

    rows = []
    for a in db.scalars(select(AdminUser).order_by(AdminUser.full_name, AdminUser.id)).all():
        act, res, avg_s = data.get(a.id, (0, 0, None))
        if a.is_active or act or res:
            rows.append(
                WorkloadRow(
                    admin_pk=a.id,
                    admin_id=a.admin_id,
                    name=a.full_name,
                    is_active=a.is_active,
                    active_now=act,
                    resolved=res,
                    avg_resolution_seconds=avg_s,
                )
            )

    act, res, avg_s = data.get(None, (0, 0, None))
    rows.append(
        WorkloadRow(
            admin_pk=None,
            admin_id=None,
            name="Unassigned",
            is_active=True,
            active_now=act,
            resolved=res,
            avg_resolution_seconds=avg_s,
        )
    )
    rows.sort(key=lambda w: (-w.active_now, -w.resolved, w.name))

    return WorkloadReport(
        date_from=r.date_from, date_to=r.date_to, days=r.days, rows=rows
    )


@router.get("/workload", response_model=WorkloadReport)
def workload(
    r: ReportRange = Depends(get_range),
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    return _build_workload(db, r)


@router.get("/workload.csv")
def workload_csv(
    request: Request,
    r: ReportRange = Depends(get_range),
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    report = _build_workload(db, r)

    rows = [
        [
            w.name,
            w.admin_id or "",
            "Active" if w.is_active else "Inactive",
            w.active_now,
            w.resolved,
            _hours(w.avg_resolution_seconds),
        ]
        for w in report.rows
    ]
    _audit_export(db, request, admin, "workload", r, len(rows))

    return _csv_response(
        f"workload_{r.date_from}_to_{r.date_to}.csv",
        [
            "Administrator",
            "Administrator ID",
            "Status",
            "Active tickets now",
            "Resolved in range",
            "Average hours to resolve",
        ],
        rows,
    )
