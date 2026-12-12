"""Stage 3: write requests need the X-Requested-With header; no cross-origin access."""
import re

import pytest

from conftest import admin_login, employee_login
from main import app
from models import Employee

WRITE = {"POST", "PUT", "PATCH", "DELETE"}
PUBLIC = {
    ("POST", "/api/admin/auth/login"),
    ("POST", "/api/admin/auth/logout"),
    ("POST", "/api/employee/auth/login"),
    ("POST", "/api/employee/auth/logout"),
}
EVIL = {"Origin": "http://evil.example"}
BAD_VALUES = ["", "servicedesk", "XMLHttpRequest", "true"]


def _writes(prefix):
    found = []
    for path, item in app.openapi()["paths"].items():
        if not path.startswith(prefix):
            continue
        for method in item:
            if method.upper() in WRITE and (method.upper(), path) not in PUBLIC:
                found.append((method.upper(), path))
    return sorted(found)


ADMIN_WRITES = _writes("/api/admin/")
EMPLOYEE_WRITES = _writes("/api/employee/")


def _call(c, method, path, headers=None):
    url = re.sub(r"\{[^}]+\}", "1", path)
    return c.request(method, url, json={}, headers=headers)


@pytest.fixture
def admin_no_header(make_client, make_admin):
    make_admin()
    c = make_client(csrf=False)
    assert admin_login(c).status_code == 200
    return c


@pytest.fixture
def employee_no_header(make_client, make_employee):
    make_employee()
    c = make_client(csrf=False)
    assert employee_login(c).status_code == 200
    return c


def test_write_routes_were_discovered():
    assert len(ADMIN_WRITES) >= 20, len(ADMIN_WRITES)
    assert len(EMPLOYEE_WRITES) >= 5, len(EMPLOYEE_WRITES)


def test_admin_writes_without_header_are_refused(admin_no_header):
    bad = []
    for method, path in ADMIN_WRITES:
        code = _call(admin_no_header, method, path).status_code
        if code != 403:
            bad.append((method, path, code))
    assert bad == []


def test_employee_writes_without_header_are_refused(employee_no_header):
    bad = []
    for method, path in EMPLOYEE_WRITES:
        code = _call(employee_no_header, method, path).status_code
        if code != 403:
            bad.append((method, path, code))
    assert bad == []


@pytest.mark.parametrize("value", BAD_VALUES)
def test_admin_writes_with_wrong_header_value_are_refused(admin_no_header, value):
    headers = {"X-Requested-With": value}
    bad = []
    for method, path in ADMIN_WRITES:
        code = _call(admin_no_header, method, path, headers).status_code
        if code != 403:
            bad.append((method, path, code))
    assert bad == []


@pytest.mark.parametrize("value", BAD_VALUES)
def test_employee_writes_with_wrong_header_value_are_refused(employee_no_header, value):
    headers = {"X-Requested-With": value}
    bad = []
    for method, path in EMPLOYEE_WRITES:
        code = _call(employee_no_header, method, path, headers).status_code
        if code != 403:
            bad.append((method, path, code))
    assert bad == []


def test_refused_admin_write_changes_nothing(admin_no_header, make_employee, make_ticket, db):
    ticket = make_ticket(make_employee())
    r = admin_no_header.patch(
        f"/api/admin/tickets/{ticket.ticket_number}/priority",
        json={"priority": "Critical"},
    )
    assert r.status_code == 403
    db.refresh(ticket)
    assert ticket.priority == "Medium"


def test_refused_employee_write_changes_nothing(employee_no_header, make_ticket, db):
    from models import TicketComment

    emp = db.query(Employee).filter_by(employee_id="EMP001").one()
    ticket = make_ticket(emp)
    r = employee_no_header.post(
        f"/api/employee/tickets/{ticket.ticket_number}/comments",
        json={"comment": "should not be saved"},
    )
    assert r.status_code == 403
    assert db.query(TicketComment).filter_by(ticket_id=ticket.id).count() == 0


def test_reads_work_without_the_header(admin_no_header, employee_no_header):
    assert admin_no_header.get("/api/admin/auth/me").status_code == 200
    assert employee_no_header.get("/api/employee/auth/me").status_code == 200


def test_no_cors_headers_for_a_foreign_origin(admin_client):
    r = admin_client.get("/api/admin/auth/me", headers=EVIL)
    assert not any(h.lower().startswith("access-control-") for h in r.headers)


def test_preflight_from_a_foreign_origin_is_not_approved(client):
    r = client.options(
        "/api/admin/tickets",
        headers={
            **EVIL,
            "Access-Control-Request-Method": "PATCH",
            "Access-Control-Request-Headers": "x-requested-with",
        },
    )
    assert "access-control-allow-origin" not in r.headers
