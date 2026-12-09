"""Add the reference data a new database needs: the Administrator role and the
default ticket categories.

Safe to run more than once. The role is added only if it is missing. The
categories are added only if the ticket_categories table is empty, so categories
that an administrator later renamed or deactivated are never recreated.
Nothing is updated or deleted.

From the backend directory:  uv run python seed_reference_data.py
In Docker:  docker compose exec backend python seed_reference_data.py
"""

from sqlalchemy import func, select

from database import SessionLocal
from models import Role, TicketCategory

ROLE_NAME = "Administrator"

DEFAULT_CATEGORIES = [
    "Hardware",
    "Software",
    "Network",
    "Email",
    "Printer",
    "Server",
    "Access / Permission",
    "Other",
]


def main() -> None:
    with SessionLocal() as db:
        if db.scalar(select(Role).where(Role.role_name == ROLE_NAME)) is None:
            db.add(Role(role_name=ROLE_NAME))
            print(f"Added role '{ROLE_NAME}'.")
        else:
            print(f"Role '{ROLE_NAME}' already exists.")

        category_count = db.scalar(select(func.count()).select_from(TicketCategory))
        if category_count == 0:
            for name in DEFAULT_CATEGORIES:
                db.add(TicketCategory(name=name, is_active=True))
            print(f"Added {len(DEFAULT_CATEGORIES)} default categories.")
        else:
            print(f"Categories already exist ({category_count}); none added.")

        db.commit()


if __name__ == "__main__":
    main()
