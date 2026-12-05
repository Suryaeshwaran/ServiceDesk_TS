from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from admin_auth import ROLE_ADMINISTRATOR, require_roles
from database import get_db
from models import AdminUser, AuditLog, Ticket, TicketCategory
from schemas import (
    CategoryAdminItem,
    CategoryCreateRequest,
    CategoryUpdateRequest,
)

router = APIRouter(prefix="/api/admin/categories", tags=["admin-categories"])

NAME_TAKEN = "A category with this name already exists"


# ---------- helpers ----------


def _audit(
    db: Session,
    request: Request,
    admin: AdminUser,
    action: str,
    category: TicketCategory,
    details: dict,
) -> None:
    db.add(
        AuditLog(
            admin_id=admin.id,
            action=action,
            entity_type="ticket_category",
            entity_id=str(category.id),
            details=details,
            ip_address=request.client.host if request.client else None,
            user_agent=(request.headers.get("user-agent") or "")[:500] or None,
        )
    )


def _name_taken(db: Session, name: str, exclude_id: int | None = None) -> bool:
    query = select(TicketCategory.id).where(
        func.lower(TicketCategory.name) == func.lower(name)
    )
    if exclude_id is not None:
        query = query.where(TicketCategory.id != exclude_id)
    return db.scalar(query) is not None


def _get_category(db: Session, category_id: int) -> TicketCategory:
    category = db.get(TicketCategory, category_id)
    if category is None:
        raise HTTPException(status_code=404, detail="Category not found")
    return category


def _item(db: Session, category: TicketCategory) -> CategoryAdminItem:
    count = db.scalar(
        select(func.count()).select_from(Ticket).where(Ticket.category_id == category.id)
    )
    return CategoryAdminItem(
        id=category.id,
        name=category.name,
        description=category.description,
        is_active=category.is_active,
        ticket_count=count or 0,
    )


# ---------- endpoints ----------


@router.get("", response_model=list[CategoryAdminItem])
def list_categories(
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        select(TicketCategory, func.count(Ticket.id))
        .outerjoin(Ticket, Ticket.category_id == TicketCategory.id)
        .group_by(TicketCategory.id)
        .order_by(TicketCategory.id)
    ).all()

    return [
        CategoryAdminItem(
            id=c.id,
            name=c.name,
            description=c.description,
            is_active=c.is_active,
            ticket_count=count,
        )
        for c, count in rows
    ]


@router.post("", response_model=CategoryAdminItem, status_code=status.HTTP_201_CREATED)
def create_category(
    payload: CategoryCreateRequest,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    if _name_taken(db, payload.name):
        raise HTTPException(status_code=409, detail=NAME_TAKEN)

    category = TicketCategory(
        name=payload.name,
        description=payload.description or None,
        is_active=True,
    )
    db.add(category)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409, detail="Could not save the category. Please try again."
        )

    _audit(
        db, request, admin, "category_created", category,
        {"name": category.name, "description": category.description},
    )
    db.commit()
    return _item(db, category)


@router.patch("/{category_id}", response_model=CategoryAdminItem)
def update_category(
    category_id: int,
    payload: CategoryUpdateRequest,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    category = _get_category(db, category_id)
    fields = payload.model_fields_set
    changes: dict = {}

    if "name" in fields:
        if payload.name is None:
            raise HTTPException(status_code=422, detail="Name cannot be empty")
        if payload.name != category.name:
            if _name_taken(db, payload.name, exclude_id=category.id):
                raise HTTPException(status_code=409, detail=NAME_TAKEN)
            changes["name"] = {"from": category.name, "to": payload.name}
            category.name = payload.name

    if "description" in fields:
        new_description = payload.description or None
        if new_description != category.description:
            changes["description"] = {
                "from": category.description,
                "to": new_description,
            }
            category.description = new_description

    if not changes:
        return _item(db, category)  # nothing to change

    _audit(db, request, admin, "category_updated", category, changes)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail=NAME_TAKEN)
    return _item(db, category)


@router.post("/{category_id}/deactivate", response_model=CategoryAdminItem)
def deactivate_category(
    category_id: int,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    # Lock all active categories in a fixed order so that two admins
    # deactivating at the same time cannot both remove the last active one
    active_ids = db.scalars(
        select(TicketCategory.id)
        .where(TicketCategory.is_active.is_(True))
        .order_by(TicketCategory.id)
        .with_for_update()
    ).all()

    category = _get_category(db, category_id)
    if not category.is_active:
        return _item(db, category)  # already inactive

    if len(active_ids) <= 1:
        raise HTTPException(
            status_code=409, detail="At least one category must stay active"
        )

    category.is_active = False
    _audit(
        db, request, admin, "category_deactivated", category, {"name": category.name}
    )
    db.commit()
    return _item(db, category)


@router.post("/{category_id}/reactivate", response_model=CategoryAdminItem)
def reactivate_category(
    category_id: int,
    request: Request,
    admin: AdminUser = Depends(require_roles(ROLE_ADMINISTRATOR)),
    db: Session = Depends(get_db),
):
    category = _get_category(db, category_id)
    if category.is_active:
        return _item(db, category)  # already active

    category.is_active = True
    _audit(
        db, request, admin, "category_reactivated", category, {"name": category.name}
    )
    db.commit()
    return _item(db, category)
