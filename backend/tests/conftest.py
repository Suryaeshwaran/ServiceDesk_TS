"""Shared test setup for the API tests.

Safety: these tests only ever touch a database whose name ends in "_test".
By default that is the DATABASE_URL database name plus "_test"
(for example servicedesk -> servicedesk_test), on the same PostgreSQL server.
Set TEST_DATABASE_URL to use another server. The test database is created
if it is missing, and its tables are emptied before every test.
"""

import os
import shutil
import tempfile
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

# Load backend/.env first so DATABASE_URL is known. The real database is
# never used: DATABASE_URL is replaced below, before the app is imported.
load_dotenv(Path(__file__).resolve().parent.parent / ".env")


def _test_database_url():
    explicit = os.getenv("TEST_DATABASE_URL")
    base = explicit or os.getenv("DATABASE_URL")
    if not base:
        raise RuntimeError(
            "Set DATABASE_URL (backend/.env) or TEST_DATABASE_URL to run the API tests"
        )
    url = make_url(base)
    name = url.database or ""
    if not name.endswith("_test"):
        if explicit:
            raise RuntimeError(
                f"TEST_DATABASE_URL must point to a database whose name ends in "
                f"'_test' (got '{name}')"
            )
        url = url.set(database=f"{name}_test")
    return url


def _create_database_if_missing(url):
    admin_url = url.set(database="postgres")
    engine = create_engine(admin_url, isolation_level="AUTOCOMMIT")
    try:
        with engine.connect() as conn:
            exists = conn.scalar(
                text("SELECT 1 FROM pg_database WHERE datname = :n"),
                {"n": url.database},
            )
            if not exists:
                conn.execute(text(f'CREATE DATABASE "{url.database}"'))
    finally:
        engine.dispose()


TEST_URL = _test_database_url()
assert TEST_URL.database.endswith("_test")
_create_database_if_missing(TEST_URL)

# Must be set before database.py is imported anywhere
os.environ["DATABASE_URL"] = TEST_URL.render_as_string(hide_password=False)
os.environ["COOKIE_SECURE"] = "false"  # the test client talks plain http
# Uploaded test files go to a temporary folder, never to the real storage
_ATTACHMENT_DIR = tempfile.mkdtemp(prefix="sd_test_attachments_")
os.environ["ATTACHMENT_DIR"] = _ATTACHMENT_DIR

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import models  # noqa: E402,F401  (registers all tables)
from database import Base, SessionLocal, engine  # noqa: E402
from main import app  # noqa: E402
from models import AdminUser, Employee, Role, Ticket, TicketCategory  # noqa: E402
from security import hash_password  # noqa: E402

CSRF_HEADERS = {"X-Requested-With": "ServiceDesk"}
ADMIN_PASSWORD = "Admin-Pass-123"
EMPLOYEE_PASSWORD = "Employee-Pass-123"


@pytest.fixture(scope="session", autouse=True)
def _schema():
    # Last safety check before anything is dropped
    assert engine.url.database.endswith("_test"), "refusing to run on a non-test database"
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield
    engine.dispose()
    shutil.rmtree(_ATTACHMENT_DIR, ignore_errors=True)


@pytest.fixture(autouse=True)
def _clean_tables(_schema):
    assert engine.url.database.endswith("_test")
    names = ", ".join(f'"{t.name}"' for t in Base.metadata.sorted_tables)
    with engine.begin() as conn:
        conn.execute(text(f"TRUNCATE TABLE {names} RESTART IDENTITY CASCADE"))
    # Ticket ids restart at 1, so uploaded files are cleared as well
    for child in Path(_ATTACHMENT_DIR).iterdir():
        shutil.rmtree(child, ignore_errors=True)
    yield


@pytest.fixture
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture
def make_client():
    """Each client has its own cookie jar, so it is its own browser."""
    clients = []

    def factory(csrf: bool = True) -> TestClient:
        c = TestClient(app)
        if csrf:
            c.headers.update(CSRF_HEADERS)
        clients.append(c)
        return c

    yield factory
    for c in clients:
        c.close()


@pytest.fixture
def client(make_client):
    return make_client()


def _get_or_create_role(db, name):
    role = db.query(Role).filter(Role.role_name == name).one_or_none()
    if role is None:
        role = Role(role_name=name)
        db.add(role)
        db.commit()
    return role


@pytest.fixture
def make_admin(db):
    def factory(
        admin_id="ADMIN1",
        password=ADMIN_PASSWORD,
        role="Administrator",
        full_name="Test Admin",
        is_active=True,
    ) -> AdminUser:
        role_row = _get_or_create_role(db, role)
        admin = AdminUser(
            admin_id=admin_id,
            full_name=full_name,
            password_hash=hash_password(password),
            role_id=role_row.id,
            is_active=is_active,
        )
        db.add(admin)
        db.commit()
        return admin

    return factory


@pytest.fixture
def make_employee(db):
    def factory(
        employee_id="EMP001",
        password=EMPLOYEE_PASSWORD,
        full_name="Test Employee",
        is_active=True,
    ) -> Employee:
        employee = Employee(
            employee_id=employee_id,
            full_name=full_name,
            password_hash=hash_password(password) if password is not None else None,
            is_active=is_active,
        )
        db.add(employee)
        db.commit()
        return employee

    return factory


@pytest.fixture
def make_category(db):
    def factory(name="Hardware", is_active=True) -> TicketCategory:
        category = TicketCategory(name=name, is_active=is_active)
        db.add(category)
        db.commit()
        return category

    return factory


@pytest.fixture
def make_ticket(db, make_category):
    """Insert a ticket straight into the database (no history rows)."""
    counter = {"n": 0}

    def factory(employee, category=None, **fields) -> Ticket:
        counter["n"] += 1
        if category is None:
            category = (
                db.query(TicketCategory).first() or make_category()
            )
        values = dict(
            ticket_number=f"TKT-2026-{counter['n']:06d}",
            employee_id=employee.id,
            category_id=category.id,
            subject="Printer is broken",
            description="It does not print",
            requested_priority="Medium",
            priority="Medium",
            status="Open",
        )
        values.update(fields)
        ticket = Ticket(**values)
        db.add(ticket)
        db.commit()
        return ticket

    return factory


def admin_login(client, admin_id="ADMIN1", password=ADMIN_PASSWORD):
    return client.post(
        "/api/admin/auth/login", json={"admin_id": admin_id, "password": password}
    )


def employee_login(client, employee_id="EMP001", password=EMPLOYEE_PASSWORD):
    return client.post(
        "/api/employee/auth/login",
        json={"employee_id": employee_id, "password": password},
    )


@pytest.fixture
def admin_client(client, make_admin):
    """A client signed in as an Administrator."""
    make_admin()
    assert admin_login(client).status_code == 200
    return client


@pytest.fixture
def employee_client(make_client, make_employee):
    """A client signed in as an employee."""
    make_employee()
    c = make_client()
    assert employee_login(c).status_code == 200
    return c
