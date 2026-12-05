import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from admin_auth import (
    LOGIN_WINDOW,
    ROLE_ADMINISTRATOR,
    SESSION_COOKIE_NAME,
    require_roles,
)
from database import get_db
from models import AdminSession, AdminUser, AuditLog, Role, Ticket
from schemas import (
    AdminAccountItem,
    AdminCreateRequest,
    AdminResetPasswordRequest,
    AdminUpdateRequest,
    ChangePasswordRequest,
)
from security import (
    hash_password,
    hash_session_token,
    password_problem,
    verify_password,
)
from ticket_rules import ACTIVE_STATUSES

router = APIRouter(prefix="/api/admin/admins", tags=["admin-accounts"])

ADMIN_ID_PATTERN = re.compile(r"^[A-Za-z0-9._-]{3,50}$")
MAX_FAILED_PASSWORD_CHANGES = 5


# ---------- helpers ----------


def _audit(
    db: Session,
    request: Request,
    actor: AdminUser,
    action: str,
    target_admin_id: str,
    details: dict | None = None,
) -> None:
    db.add(
        AuditLog(
            admin_id=actor.id,
            action=action,
            entity_type="admin_user",
            entity_id=target_admin_id,
            details=details,
            ip_address=request.client.host if request.client else None,
            user_agent=(request.headers.get("user-agent") or "")[:500] or None,
        )
    )


def _get_admin(db: Session, admin_pk: int) -> AdminUser:
    target = db.get(AdminUser, admin_pk)
    if target is None:
        raise HTTPException(status_code=404, detail="Administrator not found")
    return target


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


def _active_ticket_count(db: Session, admin_pk: int) -> int:
    return (
        db.scalar(
            select(func.count())
            .select_from(Ticket)
            .where(
                Ticket.assigned_to == admin_pk,
                Ticket.status.in_(ACTIVE_STATUSES),
            )
        )
        or 0
    )


def _item(admin: AdminUser, active_tickets: int) -> AdminAccountItem:
    return AdminAccountItem(
        id=admin.id,
        admin_id=admin.admin_id,
        full_name=admin.full_name,
        role_name=admin.role.role_name,
        is_active=admin.is_active,
        last_login_at=admin.last_login_at,
        created_at=admin.created_at,
        active_ticket_count=active_tickets,
    )


def _revoke_sessions(
    db: Session, admin_pk: int, keep_token_hash: str | None = None
) -> int:
    statement = update(AdminSession).where(
        AdminSession.admin_id == admin_pk,
        AdminSession.revoked_at.is_(None),
    )
    if keep_token_hash:
        statement = statement.where(AdminSession.token_hash != keep_token_hash)
    result = db.execute(statement.values(revoked_at=datetime.now(timezone.utc)))
    return result.rowcount or 0


# ---------- list, create, rename ----------


@router.get("", response_model=list[AdminAccountItem])
def list_admins(
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    admins = db.scalars(
        select(AdminUser)
        .options(joinedload(AdminUser.role))
        .order_by(AdminUser.is_active.desc(), AdminUser.full_name, AdminUser.id)
    ).all()

    counts = dict(
        db.execute(
            select(Ticket.assigned_to, func.count())
            .where(
                Ticket.assigned_to.is_not(None),
                Ticket.status.in_(ACTIVE_STATUSES),
            )
            .group_by(Ticket.assigned_to)
        ).all()
    )

    return [_item(a, counts.get(a.id, 0)) for a in admins]


@router.post("", response_model=AdminAccountItem, status_code=status.HTTP_201_CREATED)
def create_admin(
    payload: AdminCreateRequest,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    admin_id = payload.admin_id.strip()
    if not ADMIN_ID_PATTERN.fullmatch(admin_id):
        raise HTTPException(
            status_code=422,
            detail=(
                "Administrator ID must be 3 to 50 characters: letters, digits, "
                "dots, hyphens and underscores"
            ),
        )
    full_name = _clean_name(payload.full_name)
    _check_password(payload.password)

    # Sign-in is case-sensitive, so IDs that differ only by case would confuse people
    taken = db.scalar(
        select(AdminUser.id).where(func.lower(AdminUser.admin_id) == admin_id.lower())
    )
    if taken is not None:
        raise HTTPException(
            status_code=409, detail="This administrator ID is already in use"
        )

    role = db.scalar(select(Role).where(Role.role_name == ROLE_ADMINISTRATOR))
    if role is None:
        raise HTTPException(
            status_code=500, detail="The Administrator role is not configured"
        )

    new_admin = AdminUser(
        admin_id=admin_id,
        full_name=full_name,
        password_hash=hash_password(payload.password),
        role_id=role.id,
        is_active=True,
    )
    db.add(new_admin)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409, detail="This administrator ID is already in use"
        )

    _audit(
        db, request, admin, "admin_created", admin_id,
        {"full_name": full_name, "role": ROLE_ADMINISTRATOR, "source": "portal"},
    )
    db.commit()
    db.refresh(new_admin)
    return _item(new_admin, 0)


@router.patch("/{admin_pk}", response_model=AdminAccountItem)
def update_admin(
    admin_pk: int,
    payload: AdminUpdateRequest,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    target = _get_admin(db, admin_pk)
    full_name = _clean_name(payload.full_name)

    if full_name != target.full_name:
        _audit(
            db, request, admin, "admin_updated", target.admin_id,
            {"full_name": {"from": target.full_name, "to": full_name}},
        )
        target.full_name = full_name
        db.commit()

    return _item(target, _active_ticket_count(db, target.id))


# ---------- deactivate, reactivate ----------


@router.post("/{admin_pk}/deactivate", response_model=AdminAccountItem)
def deactivate_admin(
    admin_pk: int,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    if admin_pk == admin.id:
        raise HTTPException(
            status_code=409, detail="You cannot deactivate your own account"
        )

    # Lock every active admin (in a fixed order) so that two admins cannot
    # deactivate each other at the same moment and leave nobody active
    active_ids = set(
        db.scalars(
            select(AdminUser.id)
            .where(AdminUser.is_active.is_(True))
            .order_by(AdminUser.id)
            .with_for_update()
        ).all()
    )

    target = _get_admin(db, admin_pk)
    if not target.is_active:
        return _item(target, _active_ticket_count(db, target.id))  # already inactive

    if not (active_ids - {target.id}):
        raise HTTPException(
            status_code=409, detail="At least one administrator must stay active"
        )

    target.is_active = False
    revoked = _revoke_sessions(db, target.id)
    still_assigned = _active_ticket_count(db, target.id)
    _audit(
        db, request, admin, "admin_deactivated", target.admin_id,
        {"sessions_revoked": revoked, "active_tickets_still_assigned": still_assigned},
    )
    db.commit()
    return _item(target, still_assigned)


@router.post("/{admin_pk}/reactivate", response_model=AdminAccountItem)
def reactivate_admin(
    admin_pk: int,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    target = _get_admin(db, admin_pk)

    if not target.is_active:
        target.is_active = True
        _audit(db, request, admin, "admin_reactivated", target.admin_id)
        db.commit()

    return _item(target, _active_ticket_count(db, target.id))


# ---------- passwords ----------


@router.post("/{admin_pk}/reset-password", status_code=status.HTTP_204_NO_CONTENT)
def reset_password(
    admin_pk: int,
    payload: AdminResetPasswordRequest,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    if admin_pk == admin.id:
        raise HTTPException(
            status_code=409,
            detail="Use Change my password to change your own password",
        )

    target = _get_admin(db, admin_pk)
    _check_password(payload.new_password)

    target.password_hash = hash_password(payload.new_password)
    revoked = _revoke_sessions(db, target.id)
    _audit(
        db, request, admin, "admin_password_reset", target.admin_id,
        {"source": "portal", "sessions_revoked": revoked},
    )
    db.commit()


@router.post("/me/password", status_code=status.HTTP_204_NO_CONTENT)
def change_own_password(
    payload: ChangePasswordRequest,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    _check_password(payload.new_password)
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
            AuditLog.action == "admin_password_change_failed",
            AuditLog.admin_id == admin.id,
            AuditLog.created_at > since,
        )
    )
    if failures >= MAX_FAILED_PASSWORD_CHANGES:
        raise HTTPException(
            status_code=429,
            detail="Too many incorrect attempts. Please try again later.",
        )

    if not verify_password(admin.password_hash, payload.current_password):
        _audit(db, request, admin, "admin_password_change_failed", admin.admin_id)
        db.commit()
        raise HTTPException(status_code=400, detail="Current password is incorrect")

    admin.password_hash = hash_password(payload.new_password)

    # Sign out every other session but keep the one making this request
    token = request.cookies.get(SESSION_COOKIE_NAME)
    revoked = _revoke_sessions(
        db, admin.id, keep_token_hash=hash_session_token(token) if token else None
    )
    _audit(
        db, request, admin, "admin_password_changed", admin.admin_id,
        {"other_sessions_revoked": revoked},
    )
    db.commit()
