import os
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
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


@router.post("/login", response_model=AdminPublic)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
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