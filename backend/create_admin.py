import getpass
import sys

from sqlalchemy import select

from database import SessionLocal
from models import AdminUser, AuditLog, Role
from security import hash_password

ROLE_NAME = "Administrator"
MIN_PASSWORD_LENGTH = 12


def main() -> None:
    admin_id = input("Administrator ID: ").strip()
    full_name = input("Full name: ").strip()

    if not admin_id or not full_name:
        sys.exit("Administrator ID and full name are required.")

    password = getpass.getpass("Password: ")
    confirm = getpass.getpass("Confirm password: ")

    if password != confirm:
        sys.exit("Passwords do not match.")
    if len(password) < MIN_PASSWORD_LENGTH:
        sys.exit(f"Password must be at least {MIN_PASSWORD_LENGTH} characters.")

    with SessionLocal() as db:
        role = db.scalar(select(Role).where(Role.role_name == ROLE_NAME))
        if role is None:
            sys.exit(
                f"Role '{ROLE_NAME}' not found in the roles table. "
                "Check the reference data first."
            )

        existing = db.scalar(select(AdminUser).where(AdminUser.admin_id == admin_id))
        if existing is not None:
            sys.exit(f"Administrator ID '{admin_id}' already exists.")

        admin = AdminUser(
            admin_id=admin_id,
            full_name=full_name,
            password_hash=hash_password(password),
            role_id=role.id,
            is_active=True,
        )
        db.add(admin)
        db.flush()

        db.add(
            AuditLog(
                admin_id=admin.id,
                action="admin_created",
                entity_type="admin_user",
                entity_id=admin_id,
                details={"source": "create_admin.py", "role": ROLE_NAME},
            )
        )
        db.commit()

    print(f"Administrator '{admin_id}' created with role '{ROLE_NAME}'.")


if __name__ == "__main__":
    main()
