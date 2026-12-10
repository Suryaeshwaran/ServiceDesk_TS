import pytest
from sqlalchemy import select

from conftest import admin_login
from models import Employee, TicketComment

EMP = "/api/employee/tickets"
ADM = "/api/admin/tickets"


@pytest.fixture
def my_ticket(employee_client, make_ticket, db):
    emp = db.scalar(select(Employee).where(Employee.employee_id == "EMP001"))
    return make_ticket(emp)


@pytest.fixture
def admin(make_client, make_admin):
    make_admin()
    c = make_client()
    assert admin_login(c).status_code == 200
    return c


# ---------- employee comments ----------


def test_employee_adds_and_lists_comments(employee_client, my_ticket, db):
    url = f"{EMP}/{my_ticket.ticket_number}/comments"
    r = employee_client.post(url, json={"comment": "  Still not working  "})
    assert r.status_code == 201
    body = r.json()
    assert body["author_type"] == "Employee"
    assert body["comment"] == "Still not working"  # trimmed
    assert set(body) == {"id", "author_type", "comment", "created_at"}

    employee_client.post(url, json={"comment": "Second note"})
    listed = employee_client.get(url).json()
    assert [c["comment"] for c in listed] == ["Still not working", "Second note"]

    db.expire_all()
    row = db.scalars(select(TicketComment).order_by(TicketComment.id)).first()
    assert row.employee_id is not None and row.admin_id is None


def test_employee_comment_validation(employee_client, my_ticket):
    url = f"{EMP}/{my_ticket.ticket_number}/comments"
    assert employee_client.post(url, json={"comment": "   "}).status_code == 422
    assert employee_client.post(url, json={"comment": "x" * 2001}).status_code == 422
    assert employee_client.post(url, json={}).status_code == 422
    assert employee_client.post(url, json={"comment": "x" * 2000}).status_code == 201


def test_employee_comment_needs_login_and_csrf(client, employee_client, my_ticket):
    url = f"{EMP}/{my_ticket.ticket_number}/comments"
    assert client.get(url).status_code == 401
    assert client.post(url, json={"comment": "hi"}).status_code == 401
    employee_client.headers.pop("X-Requested-With")
    assert employee_client.post(url, json={"comment": "hi"}).status_code == 403
    assert employee_client.get(url).status_code == 200  # reading needs no header


def test_employee_cannot_touch_other_employees_ticket_comments(
    employee_client, make_employee, make_ticket
):
    other = make_employee("EMP002")
    t = make_ticket(other)
    url = f"{EMP}/{t.ticket_number}/comments"
    assert employee_client.get(url).status_code == 404
    assert employee_client.post(url, json={"comment": "hi"}).status_code == 404
    assert employee_client.get(f"{EMP}/TKT-2026-999999/comments").status_code == 404


# ---------- admin comments ----------


def test_admin_adds_comment_with_author_name(admin, my_ticket, db):
    url = f"{ADM}/{my_ticket.ticket_number}/comments"
    r = admin.post(url, json={"comment": "We are looking into it"})
    assert r.status_code == 201
    body = r.json()
    assert body["author_type"] == "Admin"
    assert body["author_name"] == "Test Admin"

    db.expire_all()
    row = db.scalars(select(TicketComment)).one()
    assert row.admin_id is not None and row.employee_id is None


def test_conversation_is_visible_to_both_sides(
    employee_client, admin, my_ticket
):
    number = my_ticket.ticket_number
    employee_client.post(f"{EMP}/{number}/comments", json={"comment": "Help please"})
    admin.post(f"{ADM}/{number}/comments", json={"comment": "On it"})
    employee_client.post(f"{EMP}/{number}/comments", json={"comment": "Thanks"})

    admin_view = admin.get(f"{ADM}/{number.lower()}/comments").json()
    assert [(c["author_type"], c["author_name"], c["comment"]) for c in admin_view] == [
        ("Employee", "Test Employee", "Help please"),
        ("Admin", "Test Admin", "On it"),
        ("Employee", "Test Employee", "Thanks"),
    ]

    employee_view = employee_client.get(f"{EMP}/{number}/comments").json()
    assert [(c["author_type"], c["comment"]) for c in employee_view] == [
        ("Employee", "Help please"),
        ("Admin", "On it"),
        ("Employee", "Thanks"),
    ]


def test_admin_comment_validation_and_unknown_ticket(admin, my_ticket):
    url = f"{ADM}/{my_ticket.ticket_number}/comments"
    assert admin.post(url, json={"comment": "  "}).status_code == 422
    assert admin.post(url, json={"comment": "x" * 2001}).status_code == 422
    assert admin.post(f"{ADM}/TKT-2026-999999/comments", json={"comment": "hi"}).status_code == 404
    assert admin.get(f"{ADM}/TKT-2026-999999/comments").status_code == 404


def test_admin_comment_access_rules(
    client, make_client, make_admin, employee_client, my_ticket
):
    url = f"{ADM}/{my_ticket.ticket_number}/comments"
    assert client.get(url).status_code == 401
    assert employee_client.get(url).status_code == 401  # employee session is not admin

    make_admin(admin_id="TECH1", role="Technician")
    tech = make_client()
    admin_login(tech, "TECH1")
    assert tech.get(url).status_code == 403
    assert tech.post(url, json={"comment": "hi"}).status_code == 403


def test_admin_comment_needs_csrf_header(admin, my_ticket):
    url = f"{ADM}/{my_ticket.ticket_number}/comments"
    admin.headers.pop("X-Requested-With")
    assert admin.post(url, json={"comment": "hi"}).status_code == 403
