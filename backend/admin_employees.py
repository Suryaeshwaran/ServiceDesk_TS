import csv
import io
import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from admin_auth import ROLE_ADMINISTRATOR, require_roles
from database import get_db
from employee_auth import revoke_employee_sessions
from models import AdminUser, AuditLog, Employee, Ticket
from schemas import (
    AdminEmployeeCreateRequest,
    AdminEmployeeItem,
    AdminEmployeeResetPasswordRequest,
    AdminEmployeeUpdateRequest,
    EmployeeImportResult,
    EmployeeImportRowError,
)
from security import hash_password, password_problem

router = APIRouter(prefix="/api/admin/employees", tags=["admin-employees"])

EMPLOYEE_ID_PATTERN = re.compile(r"^[A-Za-z0-9._-]{3,50}$")
IMPORT_COLUMNS = ("employee_id", "full_name", "password")
MAX_IMPORT_BYTES = 1024 * 1024  # 1 MB
MAX_IMPORT_ROWS = 1000


# ---------- helpers ----------


def _audit(
    db: Session,
    request: Request,
    actor: AdminUser,
    action: str,
    target_employee_id: str,
    details: dict | None = None,
) -> None:
    """Admin actions on employees. Never put passwords in details."""
    db.add(
        AuditLog(
            admin_id=actor.id,
            action=action,
            entity_type="employee",
            entity_id=target_employee_id,
            details=details,
            ip_address=request.client.host if request.client else None,
            user_agent=(request.headers.get("user-agent") or "")[:500] or None,
        )
    )


def _get_employee(db: Session, employee_pk: int) -> Employee:
    employee = db.get(Employee, employee_pk)
    if employee is None:
        raise HTTPException(status_code=404, detail="Employee not found")
    return employee


def _clean_employee_id(raw: str) -> str:
    """Trim and upper-case, then check the pattern. Returns the stored form."""
    employee_id = raw.strip().upper()
    if not EMPLOYEE_ID_PATTERN.fullmatch(employee_id):
        raise HTTPException(
            status_code=422,
            detail=(
                "Employee ID must be 3 to 50 characters: letters, digits, "
                "dots, hyphens and underscores"
            ),
        )
    return employee_id


def _clean_name(raw: str) -> str:
    name = " ".join(raw.split())
    if not name:
        raise HTTPException(status_code=422, detail="Full name is required")
    if len(name) > 150:
        raise HTTPException(
            status_code=422, detail="Full name must be at most 150 characters"
        )
    return name


def _check_password(password: str) -> None:
    problem = password_problem(password)
    if problem:
        raise HTTPException(status_code=422, detail=problem)


def _ticket_count(db: Session, employee_pk: int) -> int:
    return (
        db.scalar(
            select(func.count()).select_from(Ticket).where(Ticket.employee_id == employee_pk)
        )
        or 0
    )


def _item(employee: Employee, ticket_count: int) -> AdminEmployeeItem:
    return AdminEmployeeItem(
        id=employee.id,
        employee_id=employee.employee_id,
        full_name=employee.full_name,
        is_active=employee.is_active,
        has_password=employee.password_hash is not None,
        last_login_at=employee.last_login_at,
        password_changed_at=employee.password_changed_at,
        created_at=employee.created_at,
        ticket_count=ticket_count,
    )


# ---------- list and create ----------


@router.get("", response_model=list[AdminEmployeeItem])
def list_employees(
    q: str | None = Query(default=None, max_length=100),
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    statement = select(Employee).order_by(Employee.employee_id)
    if q and q.strip():
        term = f"%{q.strip().lower()}%"
        statement = statement.where(
            func.lower(Employee.employee_id).like(term)
            | func.lower(Employee.full_name).like(term)
        )
    employees = db.scalars(statement).all()

    counts = dict(
        db.execute(
            select(Ticket.employee_id, func.count()).group_by(Ticket.employee_id)
        ).all()
    )
    return [_item(e, counts.get(e.id, 0)) for e in employees]


@router.post("", response_model=AdminEmployeeItem, status_code=status.HTTP_201_CREATED)
def create_employee(
    payload: AdminEmployeeCreateRequest,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    employee_id = _clean_employee_id(payload.employee_id)
    full_name = _clean_name(payload.full_name)
    _check_password(payload.password)

    taken = db.scalar(select(Employee.id).where(Employee.employee_id == employee_id))
    if taken is not None:
        raise HTTPException(status_code=409, detail="This Employee ID already exists")

    employee = Employee(
        employee_id=employee_id,
        full_name=full_name,
        password_hash=hash_password(payload.password),
        password_changed_at=datetime.now(timezone.utc),
        is_active=True,
    )
    db.add(employee)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="This Employee ID already exists")

    _audit(db, request, admin, "employee_created", employee_id, {"full_name": full_name})
    db.commit()
    db.refresh(employee)
    return _item(employee, 0)


# ---------- bulk import ----------


def _is_header(row: list[str]) -> bool:
    cells = [c.strip().lower() for c in row]
    return tuple(cells) == IMPORT_COLUMNS


def _validate_import(text: str, db: Session) -> tuple[list[dict], list[EmployeeImportRowError], int]:
    """Check every row without saving. Returns (valid rows, errors, data row count).

    Error messages never include passwords.
    """
    reader = csv.reader(io.StringIO(text))
    rows: list[tuple[int, list[str]]] = []
    for row in reader:
        if not any(cell.strip() for cell in row):
            continue  # blank line
        rows.append((reader.line_num, row))

    if rows and _is_header(rows[0][1]):
        rows = rows[1:]

    errors: list[EmployeeImportRowError] = []
    valid: list[dict] = []
    seen: dict[str, int] = {}  # employee_id -> first row number in this file

    if len(rows) > MAX_IMPORT_ROWS:
        raise HTTPException(
            status_code=422,
            detail=f"A file can contain at most {MAX_IMPORT_ROWS} employees",
        )

    for line, row in rows:
        if len(row) != 3:
            errors.append(EmployeeImportRowError(
                row=line,
                message="Each row needs exactly 3 columns: employee_id, full_name, password",
            ))
            continue

        raw_id, raw_name, password = row[0], row[1], row[2]
        row_errors: list[str] = []

        employee_id = raw_id.strip().upper()
        if not EMPLOYEE_ID_PATTERN.fullmatch(employee_id):
            row_errors.append(
                "Employee ID must be 3 to 50 characters: letters, digits, dots, hyphens and underscores"
            )

        full_name = " ".join(raw_name.split())
        if not full_name:
            row_errors.append("Full name is required")
        elif len(full_name) > 150:
            row_errors.append("Full name must be at most 150 characters")

        problem = password_problem(password)
        if problem:
            row_errors.append(problem)

        if not row_errors:
            if employee_id in seen:
                row_errors.append(f"Employee ID is repeated in this file (first on row {seen[employee_id]})")
            else:
                seen[employee_id] = line

        if row_errors:
            for message in row_errors:
                errors.append(EmployeeImportRowError(row=line, message=message))
            continue

        valid.append({"employee_id": employee_id, "full_name": full_name, "password": password, "row": line})

    # Check against existing employees in one query
    if valid:
        existing = set(
            db.scalars(
                select(Employee.employee_id).where(
                    Employee.employee_id.in_([v["employee_id"] for v in valid])
                )
            ).all()
        )
        still_valid = []
        for v in valid:
            if v["employee_id"] in existing:
                errors.append(EmployeeImportRowError(
                    row=v["row"],
                    message="This Employee ID already exists",
                ))
            else:
                still_valid.append(v)
        valid = still_valid

    errors.sort(key=lambda e: e.row)
    return valid, errors, len(rows)


@router.post("/import", response_model=EmployeeImportResult)
def import_employees(
    request: Request,
    file: UploadFile = File(...),
    dry_run: bool = Query(default=False),
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    """Bulk create employees from CSV: employee_id, full_name, password.

    The whole file is checked first. If any row has an error, nothing is saved.
    A header row (employee_id,full_name,password) is optional.
    dry_run=true only checks the file and saves nothing.
    """
    data = file.file.read(MAX_IMPORT_BYTES + 1)
    if len(data) > MAX_IMPORT_BYTES:
        raise HTTPException(
            status_code=413, detail="The file is larger than 1 MB"
        )
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(status_code=422, detail="The file must be UTF-8 encoded CSV")

    valid, errors, data_rows = _validate_import(text, db)

    if data_rows == 0:
        raise HTTPException(status_code=422, detail="The file has no employee rows")

    if errors or dry_run:
        return EmployeeImportResult(
            dry_run=dry_run,
            saved=False,
            total_rows=data_rows,
            valid_rows=len(valid),
            errors=errors,
        )

    now = datetime.now(timezone.utc)
    for v in valid:
        db.add(Employee(
            employee_id=v["employee_id"],
            full_name=v["full_name"],
            password_hash=hash_password(v["password"]),
            password_changed_at=now,
            is_active=True,
        ))
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Some Employee IDs were added by someone else while the file was checked. Nothing was saved; check the file again.",
        )

    _audit(
        db, request, admin, "employee_imported", "bulk",
        {"count": len(valid), "source": "csv"},
    )
    db.commit()

    return EmployeeImportResult(
        dry_run=False,
        saved=True,
        total_rows=data_rows,
        valid_rows=len(valid),
        errors=[],
    )


# ---------- rename, password, activation ----------


@router.patch("/{employee_pk}", response_model=AdminEmployeeItem)
def update_employee(
    employee_pk: int,
    payload: AdminEmployeeUpdateRequest,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    employee = _get_employee(db, employee_pk)
    full_name = _clean_name(payload.full_name)

    if full_name != employee.full_name:
        old_name = employee.full_name
        employee.full_name = full_name
        _audit(
            db, request, admin, "employee_name_corrected", employee.employee_id,
            {"old_name": old_name, "new_name": full_name},
        )
        db.commit()

    return _item(employee, _ticket_count(db, employee.id))


@router.post("/{employee_pk}/reset-password", status_code=status.HTTP_204_NO_CONTENT)
def reset_employee_password(
    employee_pk: int,
    payload: AdminEmployeeResetPasswordRequest,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    """Set a new password without the employee's current password."""
    employee = _get_employee(db, employee_pk)
    _check_password(payload.new_password)

    employee.password_hash = hash_password(payload.new_password)
    employee.password_changed_at = datetime.now(timezone.utc)
    revoked = revoke_employee_sessions(db, employee.id)
    _audit(
        db, request, admin, "employee_password_reset", employee.employee_id,
        {"sessions_revoked": revoked},
    )
    db.commit()


@router.post("/{employee_pk}/deactivate", response_model=AdminEmployeeItem)
def deactivate_employee(
    employee_pk: int,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    """Block login and revoke sessions. Tickets, comments and attachments are kept."""
    employee = _get_employee(db, employee_pk)
    if not employee.is_active:
        return _item(employee, _ticket_count(db, employee.id))

    employee.is_active = False
    revoked = revoke_employee_sessions(db, employee.id)
    _audit(
        db, request, admin, "employee_deactivated", employee.employee_id,
        {"sessions_revoked": revoked},
    )
    db.commit()
    return _item(employee, _ticket_count(db, employee.id))


@router.post("/{employee_pk}/activate", response_model=AdminEmployeeItem)
def activate_employee(
    employee_pk: int,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    employee = _get_employee(db, employee_pk)
    if not employee.is_active:
        employee.is_active = True
        _audit(db, request, admin, "employee_activated", employee.employee_id)
        db.commit()
    return _item(employee, _ticket_count(db, employee.id))
