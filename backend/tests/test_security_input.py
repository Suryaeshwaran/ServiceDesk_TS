"""Stage 5: hostile input (SQL, markup, oversize, malformed bodies, CSV import).

These tests use clients that report a server crash as HTTP 500 instead of raising,
so a crash shows up as a clear failed assertion.
"""
from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient

from conftest import CSRF_HEADERS, admin_login, employee_login
from main import app
from models import Employee

SQLI = [
    "' OR '1'='1",
    "'; DROP TABLE tickets; --",
    '" OR ""="',
    "1; SELECT pg_sleep(5)--",
    "%",
    "_",
    "\\",
]
XSS = "<script>alert(1)</script>"
TICKETS = "/api/employee/tickets"
IMPORT = "/api/admin/employees/import"


@pytest.fixture
def soft_admin(make_admin):
    make_admin()
    c = TestClient(app, raise_server_exceptions=False)
    c.headers.update(CSRF_HEADERS)
    assert admin_login(c).status_code == 200
    yield c
    c.close()


@pytest.fixture
def soft_employee(make_employee):
    make_employee()
    c = TestClient(app, raise_server_exceptions=False)
    c.headers.update(CSRF_HEADERS)
    assert employee_login(c).status_code == 200
    yield c
    c.close()


def _payload(category_id, /, **override):
    base = {"category_id": category_id, "subject": "Subject",
            "description": "Description", "requested_priority": "Low"}
    base.update(override)
    return base


# ---------- SQL injection ----------


@pytest.mark.parametrize("payload", SQLI)
def test_ticket_search_is_not_injectable(soft_admin, make_employee, make_ticket, payload):
    emp = make_employee()
    make_ticket(emp, subject="Printer is broken")
    make_ticket(emp, subject="Screen flickers")
    r = soft_admin.get("/api/admin/tickets", params={"q": payload})
    assert r.status_code == 200
    assert r.json()["total"] == 0
    assert soft_admin.get("/api/admin/tickets").json()["total"] == 2


@pytest.mark.parametrize("payload", SQLI)
def test_employee_search_is_not_injectable(soft_admin, payload):
    assert soft_admin.get("/api/admin/employees", params={"q": payload}).status_code == 200
    assert soft_admin.get("/api/admin/employees").status_code == 200


@pytest.mark.parametrize(
    "params",
    [
        {"assignee": "1 OR 1=1"},
        {"assignee": "x"},
        {"assignee": "-1"},
        {"status": "Open' OR 1=1"},
        {"priority": "High; DROP"},
        {"category_id": "abc"},
        {"page": 0},
        {"page_size": 101},
    ],
)
def test_ticket_filters_refuse_bad_values(soft_admin, params):
    assert soft_admin.get("/api/admin/tickets", params=params).status_code == 422


@pytest.mark.parametrize("payload", ["' OR '1'='1", "../../etc/passwd", "..\\..\\x", "%00"])
def test_ticket_number_in_the_path_is_safe(soft_admin, soft_employee, payload):
    safe = quote(payload, safe="")
    # 404 (no such ticket) or 422 (input rejected) are both safe answers
    assert soft_admin.get(f"/api/admin/tickets/{safe}").status_code in (404, 422)
    assert soft_employee.get(f"{TICKETS}/{safe}").status_code in (404, 422)


# ---------- markup and SQL text are stored literally ----------


def test_markup_and_sql_text_is_stored_literally(soft_employee, make_category):
    cat = make_category()
    subject = "'; DROP TABLE tickets; --"
    r = soft_employee.post(TICKETS, json=_payload(cat.id, subject=subject, description=XSS))
    assert r.status_code == 201
    number = r.json()["ticket_number"]
    d = soft_employee.get(f"{TICKETS}/{number}")
    assert d.json()["subject"] == subject
    assert d.json()["description"] == XSS
    assert d.headers["content-type"].startswith("application/json")
    assert len(soft_employee.get(TICKETS).json()) == 1


def test_markup_in_names_is_stored_literally(soft_admin):
    name = "<img src=x onerror=alert(1)>"
    r = soft_admin.post("/api/admin/categories", json={"name": name})
    assert r.status_code == 201 and r.json()["name"] == name
    r = soft_admin.post(
        "/api/admin/employees",
        json={"employee_id": "EMP900", "full_name": name, "password": "Employee-Pass-123"},
    )
    assert r.status_code == 201 and r.json()["full_name"] == name


# ---------- oversize, wrong types, malformed bodies ----------


@pytest.mark.parametrize(
    "override",
    [
        {"subject": "x" * 201},
        {"subject": "   "},
        {"description": "x" * 5001},
        {"description": ""},
        {"category_id": 0},
        {"category_id": -1},
        {"category_id": "abc"},
        {"category_id": 999999},
        {"requested_priority": "Urgent"},
        {"requested_priority": None},
    ],
)
def test_bad_ticket_fields_are_refused(soft_employee, make_category, override):
    cat = make_category()
    r = soft_employee.post(TICKETS, json=_payload(cat.id, **override))
    assert r.status_code in (400, 422)


@pytest.mark.parametrize("comment", ["", "   ", "x" * 2001])
def test_bad_comments_are_refused(soft_employee, make_category, comment):
    cat = make_category()
    n = soft_employee.post(TICKETS, json=_payload(cat.id)).json()["ticket_number"]
    r = soft_employee.post(f"{TICKETS}/{n}/comments", json={"comment": comment})
    assert r.status_code == 422


@pytest.mark.parametrize(
    "kwargs",
    [
        {"content": b"not json", "headers": {"Content-Type": "application/json"}},
        {"json": [1, 2, 3]},
        {"json": "text"},
        {"json": None},
        {"content": b""},
    ],
)
def test_malformed_bodies_are_refused(soft_employee, soft_admin, kwargs):
    assert soft_employee.post(TICKETS, **kwargs).status_code == 422
    assert soft_admin.post("/api/admin/categories", **kwargs).status_code == 422


def test_nul_bytes_do_not_crash_the_employee_endpoints(soft_employee, make_category):
    """PostgreSQL text cannot hold NUL. A 500 here is a finding to log."""
    cat = make_category()
    nul = "a\x00b"
    r = soft_employee.post(TICKETS, json=_payload(cat.id, subject=nul))
    assert r.status_code < 500
    r = soft_employee.post(TICKETS, json=_payload(cat.id, description=nul))
    assert r.status_code < 500
    number = soft_employee.post(TICKETS, json=_payload(cat.id)).json()["ticket_number"]
    r = soft_employee.post(f"{TICKETS}/{number}/comments", json={"comment": nul})
    assert r.status_code < 500


def test_nul_bytes_do_not_crash_the_admin_endpoints(soft_admin):
    """PostgreSQL text cannot hold NUL. A 500 here is a finding to log."""
    nul = "a\x00b"
    assert soft_admin.post("/api/admin/categories", json={"name": nul}).status_code < 500
    r = soft_admin.post(
        "/api/admin/employees",
        json={"employee_id": "EMP901", "full_name": nul, "password": "Employee-Pass-123"},
    )
    assert r.status_code < 500
    r = soft_admin.post(
        "/api/admin/admins",
        json={"admin_id": "NEWADM", "full_name": nul, "password": "Admin-Pass-12345"},
    )
    assert r.status_code < 500


# ---------- employee CSV import ----------


def _csv(*rows):
    return "\n".join(rows).encode()


def _post(c, data, dry=False):
    return c.post(
        IMPORT,
        params={"dry_run": "true" if dry else "false"},
        files={"file": ("employees.csv", data, "text/csv")},
    )


def _count(db):
    db.expire_all()
    return db.query(Employee).count()


def test_import_larger_than_1mb_is_refused(admin_client):
    assert _post(admin_client, b"a" * (1024 * 1024 + 1)).status_code == 413


def test_import_with_too_many_rows_is_refused(admin_client, db):
    rows = [f"EMP{i:04d},Person {i},Valid-Pass-{i:04d}" for i in range(1001)]
    r = _post(admin_client, _csv(*rows))
    assert r.status_code == 422
    assert _count(db) == 0


@pytest.mark.parametrize("data", [b"", b"\xff\xfe\x00bad", b"\n\n"])
def test_import_with_unusable_file_is_refused(admin_client, data):
    assert _post(admin_client, data).status_code == 422


def test_import_is_all_or_nothing(admin_client, db):
    r = _post(admin_client, _csv(
        "EMP101,First Person,Valid-Pass-101",
        "EMP102,Second Person,Valid-Pass-102",
        "!!,Bad Id,Valid-Pass-103",
    ))
    body = r.json()
    assert r.status_code == 200 and body["saved"] is False and body["errors"]
    assert _count(db) == 0


def test_import_reports_duplicates_and_existing_ids(admin_client, make_employee, db):
    make_employee(employee_id="EMP001")
    r = _post(admin_client, _csv(
        "EMP001,Already Here,Valid-Pass-001",
        "NEW001,Twice,Valid-Pass-002",
        "new001,Twice Again,Valid-Pass-003",
    ))
    body = r.json()
    assert body["saved"] is False
    assert len(body["errors"]) >= 2
    assert _count(db) == 1


def test_import_dry_run_saves_nothing_and_real_run_saves(admin_client, make_client, db):
    data = _csv("employee_id,full_name,password",
                "EMP201,First Person,Valid-Pass-201",
                "EMP202,Second Person,Valid-Pass-202")
    dry = _post(admin_client, data, dry=True).json()
    assert dry["saved"] is False and dry["valid_rows"] == 2
    assert _count(db) == 0
    real = _post(admin_client, data).json()
    assert real["saved"] is True and real["valid_rows"] == 2
    assert _count(db) == 2
    assert employee_login(make_client(), "EMP201", "Valid-Pass-201").status_code == 200


def test_import_errors_never_echo_passwords(admin_client):
    secret = "Zq9-secret-pw"
    r = _post(admin_client, _csv(f"!!,Bad Id,{secret}", f"EMP5,Only Two"))
    assert r.status_code == 200
    assert secret not in r.text
    assert r.json()["errors"]