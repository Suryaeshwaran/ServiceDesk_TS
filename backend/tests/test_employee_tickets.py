import re
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import select

import ticket_service
from conftest import CSRF_HEADERS, admin_login, employee_login
from models import Employee, Ticket, TicketHistory

CATS = "/api/employee/categories"
TICKETS = "/api/employee/tickets"


def payload(category_id, **over):
    return {
        "category_id": category_id,
        "subject": "Printer is broken",
        "description": "It does not print anything",
        **over,
    }


# ---------- categories ----------


def test_categories_list_only_active_in_id_order(employee_client, make_category):
    make_category("Hardware")
    make_category("Retired", is_active=False)
    make_category("Software")
    names = [c["name"] for c in employee_client.get(CATS).json()]
    assert names == ["Hardware", "Software"]


# ---------- create ----------


def test_create_ticket(employee_client, make_category, db):
    cat = make_category()
    r = employee_client.post(TICKETS, json=payload(cat.id, requested_priority="High"))
    assert r.status_code == 201
    body = r.json()

    year = datetime.now(ZoneInfo(ticket_service.APP_TIMEZONE)).year
    assert body["ticket_number"] == f"TKT-{year}-000001"
    assert body["status"] == "Open"
    assert body["requested_priority"] == "High"
    assert body["priority"] == "High"
    assert body["category_name"] == "Hardware"
    assert body["employee_id"] == "EMP001"
    assert body["employee_name"] == "Test Employee"

    db.expire_all()
    history = db.scalars(select(TicketHistory)).one()
    assert (history.action, history.field_name, history.new_value) == ("created", "status", "Open")
    assert history.actor_type == "Employee"
    assert history.employee_id == db.scalar(select(Employee.id))


def test_priority_defaults_to_medium(employee_client, make_category):
    cat = make_category()
    body = employee_client.post(TICKETS, json=payload(cat.id)).json()
    assert body["requested_priority"] == body["priority"] == "Medium"


def test_ticket_numbers_are_sequential(employee_client, make_category):
    cat = make_category()
    numbers = [
        employee_client.post(TICKETS, json=payload(cat.id)).json()["ticket_number"]
        for _ in range(3)
    ]
    assert [int(n.rsplit("-", 1)[1]) for n in numbers] == [1, 2, 3]
    assert all(re.fullmatch(r"TKT-\d{4}-\d{6}", n) for n in numbers)


def test_text_is_trimmed(employee_client, make_category):
    cat = make_category()
    r = employee_client.post(
        TICKETS, json=payload(cat.id, subject="  Printer  ", description="  Broken  ")
    )
    assert r.status_code == 201
    assert r.json()["subject"] == "Printer"
    detail = employee_client.get(f"{TICKETS}/{r.json()['ticket_number']}").json()
    assert detail["description"] == "Broken"


def test_employee_comes_from_session_not_from_request(
    employee_client, make_employee, make_category, db
):
    other = make_employee("EMP002", full_name="Someone Else")
    cat = make_category()
    r = employee_client.post(
        TICKETS, json=payload(cat.id, employee_id="EMP002", employee_pk=other.id)
    )
    assert r.status_code == 201
    assert r.json()["employee_id"] == "EMP001"
    db.expire_all()
    ticket = db.scalars(select(Ticket)).one()
    assert ticket.employee_id != other.id


def test_create_needs_login_and_csrf_header(client, employee_client, make_category):
    cat = make_category()
    assert client.post(TICKETS, json=payload(cat.id)).status_code == 401
    employee_client.headers.pop("X-Requested-With")
    assert employee_client.post(TICKETS, json=payload(cat.id)).status_code == 403


def test_unknown_or_inactive_category_is_rejected(
    employee_client, make_category, db
):
    inactive = make_category("Retired", is_active=False)
    for cid in (9999, inactive.id):
        r = employee_client.post(TICKETS, json=payload(cid))
        assert r.status_code == 400
        assert r.json()["detail"] == "Invalid ticket category"
    assert db.scalar(select(Ticket.id)) is None


@pytest.mark.parametrize(
    "over",
    [
        {"subject": "   "},
        {"subject": "s" * 201},
        {"description": "   "},
        {"description": "d" * 5001},
        {"requested_priority": "Urgent"},
        {"category_id": 0},
    ],
)
def test_create_validation(employee_client, make_category, db, over):
    cat = make_category()
    body = payload(cat.id)
    body.update(over)
    assert employee_client.post(TICKETS, json=body).status_code == 422
    assert db.scalar(select(Ticket.id)) is None


def test_limits_are_accepted_at_the_edge(employee_client, make_category):
    cat = make_category()
    r = employee_client.post(
        TICKETS, json=payload(cat.id, subject="s" * 200, description="d" * 5000)
    )
    assert r.status_code == 201


# ---------- list and detail ----------


def test_employee_sees_only_own_tickets_newest_first(
    employee_client, make_employee, make_ticket, db
):
    other = make_employee("EMP002")
    emp1 = db.scalar(select(Employee).where(Employee.employee_id == "EMP001"))
    make_ticket(emp1, subject="first")
    make_ticket(other, subject="not mine")
    make_ticket(emp1, subject="second")

    items = employee_client.get(TICKETS).json()
    assert [t["subject"] for t in items] == ["second", "first"]


def test_list_needs_login(client):
    assert client.get(TICKETS).status_code == 401


def own_ticket(make_ticket, db):
    emp = db.scalar(select(Employee).where(Employee.employee_id == "EMP001"))
    return make_ticket(emp)


def test_detail_of_own_ticket(employee_client, make_ticket, db):
    t = own_ticket(make_ticket, db)
    r = employee_client.get(f"{TICKETS}/{t.ticket_number}")
    assert r.status_code == 200
    body = r.json()
    assert body["ticket_number"] == t.ticket_number
    assert body["employee_id"] == "EMP001"
    assert body["status"] == "Open"
    assert body["history"] == []
    # nothing about assignment is exposed to employees
    assert "assigned_admin_id" not in body and "assigned_to" not in body


def test_ticket_number_lookup_ignores_case_and_spaces(employee_client, make_ticket, db):
    t = own_ticket(make_ticket, db)
    assert employee_client.get(f"{TICKETS}/{t.ticket_number.lower()}").status_code == 200


def test_other_employees_ticket_is_404(employee_client, make_employee, make_ticket):
    other = make_employee("EMP002")
    t = make_ticket(other)
    assert employee_client.get(f"{TICKETS}/{t.ticket_number}").status_code == 404
    assert employee_client.get(f"{TICKETS}/TKT-2026-999999").status_code == 404


def test_detail_needs_login(client, make_employee, make_ticket):
    t = make_ticket(make_employee())
    assert client.get(f"{TICKETS}/{t.ticket_number}").status_code == 401


def test_employee_sees_status_and_priority_history_only(
    employee_client, make_client, make_admin, make_category
):
    cat = make_category()
    number = employee_client.post(TICKETS, json=payload(cat.id)).json()["ticket_number"]

    make_admin()
    admin = make_client()
    assert admin_login(admin).status_code == 200
    admin_id = admin.get("/api/admin/auth/me").json()["id"]
    base = f"/api/admin/tickets/{number}"
    assert admin.patch(f"{base}/assignment", json={"assigned_admin_id": admin_id}).status_code == 200
    assert admin.patch(f"{base}/priority", json={"priority": "High"}).status_code == 200
    assert admin.patch(f"{base}/status", json={"status": "In Progress"}).status_code == 200
    assert admin.patch(
        f"{base}/status", json={"status": "Resolved", "resolution_notes": "Replaced toner"}
    ).status_code == 200

    detail = employee_client.get(f"{TICKETS}/{number}").json()
    fields = {h["field_name"] for h in detail["history"]}
    assert fields <= {"status", "priority"}
    assert "assigned_to" not in fields and "resolution_notes" not in fields
    assert [h["new_value"] for h in detail["history"]] == [
        "Open", "High", "In Progress", "Resolved",
    ]
    assert detail["status"] == "Resolved"
    assert detail["priority"] == "High"
    assert detail["requested_priority"] == "Medium"  # the original request is kept
    assert detail["resolution_notes"] == "Replaced toner"
    assert detail["resolved_at"] is not None
