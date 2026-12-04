import getpass
import sys
from datetime import datetime, timezone

from sqlalchemy import select, update

from database import SessionLocal
from models import AdminSession, AdminUser, AuditLog
from security import hash_password

MIN_PASSWORD_LENGTH = 8
MAX_PASSWORD_LENGTH = 128  # the login form rejects anything longer


def main() -> None:
    admin_id = input("Administrator ID: ").strip()
    if not admin_id:
        sys.exit("Administrator ID is required.")

    password = getpass.getpass("New password: ")
    confirm = getpass.getpass("Confirm new password: ")

    if password != confirm:
        sys.exit("Passwords do not match.")
    if len(password) < MIN_PASSWORD_LENGTH:
        sys.exit(f"Password must be at least {MIN_PASSWORD_LENGTH} characters.")
    if len(password) > MAX_PASSWORD_LENGTH:
        sys.exit(f"Password must be at most {MAX_PASSWORD_LENGTH} characters.")

    with SessionLocal() as db:
        admin = db.scalar(select(AdminUser).where(AdminUser.admin_id == admin_id))
        if admin is None:
            sys.exit(f"Administrator ID '{admin_id}' not found.")

        admin.password_hash = hash_password(password)

        # Sign the admin out everywhere: old sessions must not survive a reset
        revoked = db.execute(
            update(AdminSession)
            .where(
                AdminSession.admin_id == admin.id,
                AdminSession.revoked_at.is_(None),
            )
            .values(revoked_at=datetime.now(timezone.utc))
        ).rowcount

        db.add(
            AuditLog(
                admin_id=admin.id,
                action="admin_password_reset",
                entity_type="admin_user",
                entity_id=admin_id,
                details={
                    "source": "reset_admin_password.py",
                    "sessions_revoked": revoked,
                },
            )
        )
        db.commit()
        active = admin.is_active

    print(f"Password updated for '{admin_id}'. Sessions signed out: {revoked}.")
    if not active:
        print("Note: this account is inactive and still cannot log in.")


if __name__ == "__main__":
    main()
