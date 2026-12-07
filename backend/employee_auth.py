import math
import os
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from database import get_db
from models import AuditLog, Employee, EmployeeSession
from schemas import (
    EmployeeChangePasswordRequest,
    EmployeeLoginRequest,
    EmployeeMePublic,
)
from security import (
    hash_password,
    hash_session_token,
    generate_session_token,
    needs_rehash,
    password_problem,
    verify_dummy,
    verify_password,
)

router = APIRouter(prefix="/api/employee/auth", tags=["employee-auth"])

EMPLOYEE_SESSION_COOKIE_NAME = "sd_employee_session"
SESSION_LIFETIME = timedelta(hours=8)
ACTIVITY_UPDATE_INTERVAL = timedelta(minutes=1)
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"
CSRF_HEADER_NAME = "x-requested-with"
CSRF_HEADER_VALUE = "ServiceDesk"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
LOGIN_WINDOW = timedelta(minutes=int(os.getenv("LOGIN_WINDOW_MINUTES", "15")))
MAX_FAILED_PER_EMPLOYEE_ID = int(os.getenv("LOGIN_MAX_FAILED_PER_ADMIN_ID", "10"))
MAX_FAILED_PER_IP = int(os.getenv("LOGIN_MAX_FAILED_PER_IP", "20"))
MAX_FAILED_PASSWORD_CHANGES = 10

GENERIC_LOGIN_ERROR = "Invalid Employee ID or password"


# ---------- helpers ----------


def _audit(
    db: Session,
    request: Request,
    action: str,
    employee: Employee | None,
    entity_id: str,
    details: dict | None = None,
) -> None:
    """Employee events are stored in audit_logs with admin_id NULL.

    The employee's Employee ID goes in entity_id, so the audit viewer can
    search it. Employee IDs are not admin IDs, so employee events never
    use the admin_id column.
    """
    db.add(
        AuditLog(
            admin_id=None,
            action=action,
            entity_type="employee",
            entity_id=entity_id,
            details=details,
            ip_address=request.client.host if request.client else None,
            user_agent=(request.headers.get("user-agent") or "")[:500] or None,
        )
    )


def _enforce_login_rate_limit(
    db: Session, request: Request, attempted_id: str
) -> None:
    """Employee login limits. Counted from audit_logs (employee_login_failed).

    Employee failures never count against administrator logins, and the other
    way round, because the action names differ.
    """
    now = datetime.now(timezone.utc)
    since = now - LOGIN_WINDOW
    ip = request.client.host if request.client else None

    checks = [
        ("employee_id", AuditLog.entity_id == attempted_id, MAX_FAILED_PER_EMPLOYEE_ID)
    ]
    if ip:
        checks.append(("ip", AuditLog.ip_address == ip, MAX_FAILED_PER_IP))

    blocked_by: list[str] = []
    retry_after = 1

    for name, condition, limit in checks:
        conditions = (
            AuditLog.action == "employee_login_failed",
            AuditLog.created_at > since,
            condition,
        )
        count = db.scalar(
            select(func.count()).select_from(AuditLog).where(*conditions)
        )
        if count >= limit:
            # The failure that must age out before the count drops below the limit
            oldest_relevant = db.scalar(
                select(AuditLog.created_at)
                .where(*conditions)
                .order_by(AuditLog.created_at.asc())
                .offset(count - limit)
                .limit(1)
            )
            wait = math.ceil((oldest_relevant + LOGIN_WINDOW - now).total_seconds())
            retry_after = max(retry_after, wait)
            blocked_by.append(name)

    if blocked_by:
        _audit(
            db,
            request,
            "employee_login_rate_limited",
            None,
            attempted_id,
            {"blocked_by": blocked_by},
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed login attempts. Please try again later.",
            headers={"Retry-After": str(retry_after)},
        )


def revoke_employee_sessions(
    db: Session, employee_pk: int, keep_token_hash: str | None = None
) -> int:
    """Revoke an employee's sessions. Used by password change and admin actions."""
    statement = update(EmployeeSession).where(
        EmployeeSession.employee_id == employee_pk,
        EmployeeSession.revoked_at.is_(None),
    )
    if keep_token_hash:
        statement = statement.where(EmployeeSession.token_hash != keep_token_hash)
    result = db.execute(statement.values(revoked_at=datetime.now(timezone.utc)))
    return result.rowcount or 0


def _to_public(employee: Employee) -> EmployeeMePublic:
    return EmployeeMePublic(
        employee_id=employee.employee_id,
        full_name=employee.full_name,
        last_login_at=employee.last_login_at,
    )


# ---------- dependency ----------


def get_current_employee(
    request: Request, db: Session = Depends(get_db)
) -> Employee:
    """Load the logged-in employee from the session cookie.

    Use this instead of any client-supplied Employee ID.
    """
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Not authenticated",
    )

    token = request.cookies.get(EMPLOYEE_SESSION_COOKIE_NAME)
    if not token:
        raise unauthorized

    now = datetime.now(timezone.utc)

    session = db.scalar(
        select(EmployeeSession).where(
            EmployeeSession.token_hash == hash_session_token(token),
            EmployeeSession.revoked_at.is_(None),
            EmployeeSession.expires_at > now,
        )
    )
    if session is None:
        raise unauthorized

    employee = session.employee
    if not employee.is_active:
        raise unauthorized

    # Same CSRF guard as admin: write methods need the custom header
    if (
        request.method not in SAFE_METHODS
        and request.headers.get(CSRF_HEADER_NAME) != CSRF_HEADER_VALUE
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Invalid request"
        )

    # Avoid a database write on every single request
    if (
        session.last_activity_at is None
        or now - session.last_activity_at > ACTIVITY_UPDATE_INTERVAL
    ):
        session.last_activity_at = now
        db.commit()

    return employee


# ---------- endpoints ----------


@router.post("/login", response_model=EmployeeMePublic)
def login(
    payload: EmployeeLoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    _enforce_login_rate_limit(db, request, payload.employee_id)

    employee = db.scalar(
        select(Employee).where(Employee.employee_id == payload.employee_id)
    )

    failure_reason = None
    if employee is None:
        verify_dummy(payload.password)  # keep timing similar to a real check
        failure_reason = "unknown_employee_id"
    elif employee.password_hash is None:
        verify_dummy(payload.password)
        failure_reason = "no_password_set"
    elif not verify_password(employee.password_hash, payload.password):
        failure_reason = "wrong_password"
    elif not employee.is_active:
        failure_reason = "inactive_account"

    if failure_reason:
        _audit(
            db,
            request,
            "employee_login_failed",
            employee,
            payload.employee_id,
            {"reason": failure_reason},
        )
        db.commit()
        # One generic message for every failure, so IDs cannot be probed
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=GENERIC_LOGIN_ERROR,
        )

    now = datetime.now(timezone.utc)
    token = generate_session_token()

    db.add(
        EmployeeSession(
            employee_id=employee.id,
            token_hash=hash_session_token(token),
            expires_at=now + SESSION_LIFETIME,
            last_activity_at=now,
        )
    )
    employee.last_login_at = now

    if needs_rehash(employee.password_hash):
        employee.password_hash = hash_password(payload.password)

    _audit(db, request, "employee_login_success", employee, employee.employee_id)
    db.commit()

    response.set_cookie(
        key=EMPLOYEE_SESSION_COOKIE_NAME,
        value=token,
        max_age=int(SESSION_LIFETIME.total_seconds()),
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
        path="/",
    )
    return _to_public(employee)


@router.get("/me", response_model=EmployeeMePublic)
def me(employee: Employee = Depends(get_current_employee)):
    return _to_public(employee)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request, db: Session = Depends(get_db)):
    token = request.cookies.get(EMPLOYEE_SESSION_COOKIE_NAME)

    if token:
        session = db.scalar(
            select(EmployeeSession).where(
                EmployeeSession.token_hash == hash_session_token(token),
                EmployeeSession.revoked_at.is_(None),
            )
        )
        if session is not None:
            session.revoked_at = datetime.now(timezone.utc)
            _audit(
                db,
                request,
                "employee_logout",
                session.employee,
                session.employee.employee_id,
            )
            db.commit()

    # Always clear the cookie. Attributes must match those used in set_cookie.
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    response.delete_cookie(
        key=EMPLOYEE_SESSION_COOKIE_NAME,
        path="/",
        secure=COOKIE_SECURE,
        httponly=True,
        samesite="lax",
    )
    return response


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    payload: EmployeeChangePasswordRequest,
    request: Request,
    employee: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
):
    problem = password_problem(payload.new_password)
    if problem:
        raise HTTPException(status_code=422, detail=problem)
    if payload.new_password == payload.current_password:
        raise HTTPException(
            status_code=422,
            detail="The new password must be different from the current one",
        )

    # Limit guessing of the current password from a signed-in session
    since = datetime.now(timezone.utc) - LOGIN_WINDOW
    failures = db.scalar(
        select(func.count())
        .select_from(AuditLog)
        .where(
            AuditLog.action == "employee_password_change_failed",
            AuditLog.entity_id == employee.employee_id,
            AuditLog.created_at > since,
        )
    )
    if failures >= MAX_FAILED_PASSWORD_CHANGES:
        raise HTTPException(
            status_code=429,
            detail="Too many incorrect attempts. Please try again later.",
        )

    if employee.password_hash is None or not verify_password(
        employee.password_hash, payload.current_password
    ):
        _audit(
            db, request, "employee_password_change_failed",
            employee, employee.employee_id,
        )
        db.commit()
        raise HTTPException(status_code=400, detail="Current password is incorrect")

    employee.password_hash = hash_password(payload.new_password)
    employee.password_changed_at = datetime.now(timezone.utc)

    # Sign out every other session but keep the one making this request
    token = request.cookies.get(EMPLOYEE_SESSION_COOKIE_NAME)
    revoked = revoke_employee_sessions(
        db,
        employee.id,
        keep_token_hash=hash_session_token(token) if token else None,
    )
    _audit(
        db, request, "employee_password_changed", employee, employee.employee_id,
        {"other_sessions_revoked": revoked},
    )
    db.commit()
