import math
import os
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select, func
from sqlalchemy.orm import Session

from database import get_db
from models import AdminSession, AdminUser, AuditLog
from schemas import AdminPublic, LoginRequest
from security import (
    generate_session_token,
    hash_password,
    hash_session_token,
    needs_rehash,
    verify_dummy,
    verify_password,
)

router = APIRouter(prefix="/api/admin/auth", tags=["admin-auth"])

SESSION_COOKIE_NAME = "sd_admin_session"
SESSION_LIFETIME = timedelta(hours=8)
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"
ACTIVITY_UPDATE_INTERVAL = timedelta(minutes=1)
ROLE_ADMINISTRATOR = "Administrator"
CSRF_HEADER_NAME = "x-requested-with"
CSRF_HEADER_VALUE = "ServiceDesk"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
LOGIN_WINDOW = timedelta(minutes=int(os.getenv("LOGIN_WINDOW_MINUTES", "15")))
MAX_FAILED_PER_ADMIN_ID = int(os.getenv("LOGIN_MAX_FAILED_PER_ADMIN_ID", "10"))
MAX_FAILED_PER_IP = int(os.getenv("LOGIN_MAX_FAILED_PER_IP", "20"))

def _to_public(admin: AdminUser) -> AdminPublic:
    return AdminPublic(
        id=admin.id,
        admin_id=admin.admin_id,
        full_name=admin.full_name,
        role_name=admin.role.role_name,
        last_login_at=admin.last_login_at,
    )


def _audit(
    db: Session,
    request: Request,
    action: str,
    admin_pk: int | None,
    attempted_id: str,
    details: dict | None = None,
) -> None:
    db.add(
        AuditLog(
            admin_id=admin_pk,
            action=action,
            entity_type="admin_user",
            entity_id=attempted_id,
            details=details,
            ip_address=request.client.host if request.client else None,
            user_agent=(request.headers.get("user-agent") or "")[:500] or None,
        )
    )

def _enforce_login_rate_limit(
    db: Session, request: Request, attempted_id: str
) -> None:
    now = datetime.now(timezone.utc)
    since = now - LOGIN_WINDOW
    ip = request.client.host if request.client else None

    checks = [("admin_id", AuditLog.entity_id == attempted_id, MAX_FAILED_PER_ADMIN_ID)]
    if ip:
        checks.append(("ip", AuditLog.ip_address == ip, MAX_FAILED_PER_IP))

    blocked_by: list[str] = []
    retry_after = 1

    for name, condition, limit in checks:
        conditions = (
            AuditLog.action == "login_failed",
            AuditLog.created_at > since,
            condition,
        )
        count = db.scalar(select(func.count()).select_from(AuditLog).where(*conditions))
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
            "login_rate_limited",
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

@router.post("/login", response_model=AdminPublic)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    _enforce_login_rate_limit(db, request, payload.admin_id)

    admin = db.scalar(
        select(AdminUser).where(AdminUser.admin_id == payload.admin_id)
    )

    failure_reason = None
    if admin is None:
        verify_dummy(payload.password)  # keep timing similar to a real check
        failure_reason = "unknown_admin_id"
    elif not verify_password(admin.password_hash, payload.password):
        failure_reason = "wrong_password"
    elif not admin.is_active:
        failure_reason = "inactive_account"

    if failure_reason:
        _audit(
            db,
            request,
            "login_failed",
            admin.id if admin else None,
            payload.admin_id,
            {"reason": failure_reason},
        )
        db.commit()
        # One generic message for every failure
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid administrator ID or password",
        )

    now = datetime.now(timezone.utc)
    token = generate_session_token()

    db.add(
        AdminSession(
            admin_id=admin.id,
            token_hash=hash_session_token(token),
            expires_at=now + SESSION_LIFETIME,
            last_activity_at=now,
        )
    )
    admin.last_login_at = now

    if needs_rehash(admin.password_hash):
        admin.password_hash = hash_password(payload.password)

    _audit(db, request, "login_success", admin.id, payload.admin_id)
    db.commit()

    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=int(SESSION_LIFETIME.total_seconds()),
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
        path="/",
    )
    return _to_public(admin)

def get_current_admin(
    request: Request, db: Session = Depends(get_db)
) -> AdminUser:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Not authenticated",
    )

    token = request.cookies.get(SESSION_COOKIE_NAME)
    if not token:
        raise unauthorized

    now = datetime.now(timezone.utc)

    session = db.scalar(
        select(AdminSession).where(
            AdminSession.token_hash == hash_session_token(token),
            AdminSession.revoked_at.is_(None),
            AdminSession.expires_at > now,
        )
    )
    if session is None:
        raise unauthorized

    admin = session.admin
    if not admin.is_active:
        raise unauthorized

    # Extra CSRF guard: a cross-site page cannot send this header without a
    # CORS preflight, and no cross-origin access is allowed.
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

    return admin


@router.get("/me", response_model=AdminPublic)
def me(admin: AdminUser = Depends(get_current_admin)):
    return _to_public(admin)

@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request, db: Session = Depends(get_db)):
    token = request.cookies.get(SESSION_COOKIE_NAME)

    if token:
        session = db.scalar(
            select(AdminSession).where(
                AdminSession.token_hash == hash_session_token(token),
                AdminSession.revoked_at.is_(None),
            )
        )
        if session is not None:
            session.revoked_at = datetime.now(timezone.utc)
            _audit(
                db,
                request,
                "logout",
                session.admin_id,
                session.admin.admin_id,
            )
            db.commit()

    # Always clear the cookie, even if the session was already invalid.
    # Attributes must match those used in set_cookie.
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/",
        secure=COOKIE_SECURE,
        httponly=True,
        samesite="lax",
    )
    return response
def require_roles(*allowed_roles: str):
    """Dependency factory: allow only admins whose role is in allowed_roles."""

    def checker(
        request: Request,
        admin: AdminUser = Depends(get_current_admin),
        db: Session = Depends(get_db),
    ) -> AdminUser:
        if admin.role.role_name not in allowed_roles:
            _audit(
                db,
                request,
                "access_denied",
                admin.id,
                admin.admin_id,
                {
                    "method": request.method,
                    "path": request.url.path,
                    "required_roles": list(allowed_roles),
                },
            )
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to perform this action",
            )
        return admin

    return checker