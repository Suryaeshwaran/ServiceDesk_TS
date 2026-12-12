"""Stage 4: business-rule bypass attempts (tickets, accounts, categories)."""
import pytest
from sqlalchemy import select

import admin_admins
from conftest import (
    ADMIN_PASSWORD,
    EMPLOYEE_PASSWORD,
    admin_login,
    employee_login,
)
from models import AdminUser, Employee, TicketCategory, TicketComment
from ticket_rules import ALLOWED_STATUS_TRANSITIONS, STATUSES

T = "/api/admin/tickets"
A = "/api/admin/admins"
C = "/api/admin/categories"
E = "/api/admin/employees"
WRONG = "Wrong-Pass-999"

ALLOWED = [(a, b) for a in STATUSES for b in ALLOWED_STATUS_TRANSITIONS[a]]
FORBIDDEN = [
    (a, b) for a in STATUSES for b in STATUSES if b not in ALLOWED_STATUS_TRANSITIONS[a]
]


def admin_pk(db, admin_id="ADMIN1"):
    return db.scalar(select(AdminUser.id).where(AdminUser.admin_id == admin_id))


def employee_pk(db, employee_id="EMP001"):
    return db.scalar(select(Employee.id).where(Employee.employee_id == employee_id))


# ---------- ticket status rules ----------


@pytest.mark.parametrize("old,new", FORBIDDEN)
def test_forbidden_status_changes_are_refused(admin_client, make_employee, make_ticket, old, new):
    t = make_ticket(make_employee(), status=old)
    r = admin_client.patch(f"{T}/{t.ticket_number}/status", json={"status": new})
    assert r.status_code == 409


@pytest.mark.parametrize("old,new", ALLOWED)
def test_allowed_status_changes_work(admin_client, make_employee, make_ticket, old, new):
    t = make_ticket(make_employee(), status=old)
    payload = {"status": new}
    if new == "Resolved":
        payload["resolution_notes"] = "Fixed it"
    r = admin_client.patch(f"{T}/{t.ticket_number}/status", json=payload)
    assert r.status_code == 200
    assert r.json()["status"] == new


@pytest.mark.parametrize("notes", [None, "", "   "])
def test_resolving_needs_notes(admin_client, make_employee, make_ticket, notes):
    t = make_ticket(make_employee(), status="Open")
    r = admin_client.patch(
        f"{T}/{t.ticket_number}/status",
        json={"status": "Resolved", "resolution_notes": notes},
    )
    assert r.status_code == 422


def test_notes_are_only_allowed_when_resolving(admin_client, make_employee, make_ticket):
    t = make_ticket(make_employee(), status="Open")
    r = admin_client.patch(
        f"{T}/{t.ticket_number}/status",
        json={"status": "In Progress", "resolution_notes": "not yet"},
    )
    assert r.status_code == 422


def test_reopening_clears_resolution(admin_client, make_employee, make_ticket):
    t = make_ticket(make_employee(), status="Open")
    n = t.ticket_number
    r = admin_client.patch(
        f"{T}/{n}/status", json={"status": "Resolved", "resolution_notes": "Done"}
    )
    assert r.status_code == 200 and r.json()["resolved_at"] is not None
    r = admin_client.patch(f"{T}/{n}/status", json={"status": "In Progress"})
    body = r.json()
    assert r.status_code == 200
    assert body["resolution_notes"] is None and body["resolved_at"] is None


@pytest.mark.parametrize(
    "sub,payload",
    [
        ("priority", {"priority": "High"}),
        ("status", {"status": "In Progress"}),
        ("assignment", {"assigned_admin_id": 1}),
    ],
)
def test_closed_ticket_is_final(admin_client, make_employee, make_ticket, sub, payload):
    t = make_ticket(make_employee(), status="Closed")
    r = admin_client.patch(f"{T}/{t.ticket_number}/{sub}", json=payload)
    assert r.status_code == 409


def test_comments_are_still_allowed_on_closed_tickets(
    admin_client, employee_client, make_ticket, db
):
    emp = db.query(Employee).filter_by(employee_id="EMP001").one()
    t = make_ticket(emp, status="Closed")
    n = t.ticket_number
    assert admin_client.post(f"{T}/{n}/comments", json={"comment": "IT note"}).status_code == 201
    r = employee_client.post(f"/api/employee/tickets/{n}/comments", json={"comment": "thanks"})
    assert r.status_code == 201


def test_assignment_needs_an_active_existing_admin(
    admin_client, make_admin, make_employee, make_ticket
):
    inactive = make_admin(admin_id="GONE1", is_active=False)
    t = make_ticket(make_employee())
    url = f"{T}/{t.ticket_number}/assignment"
    for bad in (inactive.id, 999999):
        assert admin_client.patch(url, json={"assigned_admin_id": bad}).status_code == 400
    for bad in (0, -5):
        assert admin_client.patch(url, json={"assigned_admin_id": bad}).status_code == 422


def test_invalid_priority_and_status_values_are_refused(admin_client, make_employee, make_ticket):
    t = make_ticket(make_employee())
    n = t.ticket_number
    assert admin_client.patch(f"{T}/{n}/priority", json={"priority": "Urgent"}).status_code == 422
    assert admin_client.patch(f"{T}/{n}/status", json={"status": "Done"}).status_code == 422


def test_admin_comment_author_cannot_be_spoofed(admin_client, make_employee, make_ticket, db):
    emp = make_employee()
    t = make_ticket(emp)
    r = admin_client.post(
        f"{T}/{t.ticket_number}/comments",
        json={"comment": "hi", "author_type": "Employee", "employee_id": emp.id},
    )
    assert r.status_code == 201
    row = db.query(TicketComment).filter_by(ticket_id=t.id).one()
    assert row.author_type == "Admin"
    assert row.admin_id == admin_pk(db)
    assert row.employee_id is None


def test_employee_cannot_submit_an_invalid_priority(employee_client, make_category):
    cat = make_category()
    r = employee_client.post(
        "/api/employee/tickets",
        json={"category_id": cat.id, "subject": "S", "description": "D",
              "requested_priority": "Urgent"},
    )
    assert r.status_code == 422


# ---------- administrator accounts ----------


def test_cannot_deactivate_yourself(admin_client, db):
    me = admin_pk(db)
    assert admin_client.post(f"{A}/{me}/deactivate").status_code == 409
    db.expire_all()
    assert db.get(AdminUser, me).is_active is True


def test_deactivating_another_admin_signs_them_out(admin_client, make_admin, make_client, db):
    make_admin(admin_id="ADMIN2")
    c2 = make_client()
    assert admin_login(c2, "ADMIN2").status_code == 200
    r = admin_client.post(f"{A}/{admin_pk(db, 'ADMIN2')}/deactivate")
    assert r.status_code == 200
    assert c2.get("/api/admin/auth/me").status_code == 401
    assert admin_login(make_client(), "ADMIN2").status_code == 401
    # and reactivation restores access
    assert admin_client.post(f"{A}/{admin_pk(db, 'ADMIN2')}/reactivate").status_code == 200
    assert admin_login(make_client(), "ADMIN2").status_code == 200


def test_create_admin_rules(admin_client):
    good = {"admin_id": "NEWADM", "full_name": "New Admin", "password": ADMIN_PASSWORD}
    for bad_id in ("ab", "bad id", "x;y", "a" * 51):
        r = admin_client.post(A, json={**good, "admin_id": bad_id})
        assert r.status_code == 422, bad_id
    assert admin_client.post(A, json={**good, "password": "short1"}).status_code == 422
    assert admin_client.post(A, json={**good, "full_name": "   "}).status_code == 422
    assert admin_client.post(A, json={**good, "full_name": "n" * 151}).status_code == 422
    r = admin_client.post(A, json=good)
    assert r.status_code == 201
    assert "hash" not in r.text.lower()
    assert admin_client.post(A, json={**good, "admin_id": "newadm"}).status_code == 409
    assert admin_client.post(A, json={**good, "admin_id": "admin1"}).status_code == 409


def test_reset_other_admins_password(admin_client, make_admin, make_client, db):
    make_admin(admin_id="ADMIN2")
    c2 = make_client()
    assert admin_login(c2, "ADMIN2").status_code == 200
    pk2 = admin_pk(db, "ADMIN2")
    assert admin_client.post(f"{A}/{admin_pk(db)}/reset-password",
                             json={"new_password": "Reset-Pass-789"}).status_code == 409
    assert admin_client.post(f"{A}/{pk2}/reset-password",
                             json={"new_password": "short1"}).status_code == 422
    r = admin_client.post(f"{A}/{pk2}/reset-password", json={"new_password": "Reset-Pass-789"})
    assert r.status_code == 204
    assert c2.get("/api/admin/auth/me").status_code == 401
    assert admin_login(make_client(), "ADMIN2", ADMIN_PASSWORD).status_code == 401
    assert admin_login(make_client(), "ADMIN2", "Reset-Pass-789").status_code == 200


def test_own_password_change_rules(admin_client, make_client):
    url = f"{A}/me/password"
    new = "New-Admin-Pass-456"
    assert admin_client.post(url, json={"current_password": WRONG, "new_password": new}).status_code == 400
    assert admin_client.post(url, json={"current_password": ADMIN_PASSWORD,
                                        "new_password": ADMIN_PASSWORD}).status_code == 422
    assert admin_client.post(url, json={"current_password": ADMIN_PASSWORD,
                                        "new_password": "short1"}).status_code == 422
    other = make_client()
    assert admin_login(other).status_code == 200
    r = admin_client.post(url, json={"current_password": ADMIN_PASSWORD, "new_password": new})
    assert r.status_code == 204
    assert other.get("/api/admin/auth/me").status_code == 401
    assert admin_client.get("/api/admin/auth/me").status_code == 200
    assert admin_login(make_client(), password=ADMIN_PASSWORD).status_code == 401
    assert admin_login(make_client(), password=new).status_code == 200


def test_own_password_guessing_is_locked_out(admin_client):
    url = f"{A}/me/password"
    for _ in range(admin_admins.MAX_FAILED_PASSWORD_CHANGES):
        r = admin_client.post(url, json={"current_password": WRONG,
                                         "new_password": "New-Admin-Pass-456"})
        assert r.status_code == 400
    r = admin_client.post(url, json={"current_password": ADMIN_PASSWORD,
                                     "new_password": "New-Admin-Pass-456"})
    assert r.status_code == 429


# ---------- categories ----------


def test_duplicate_category_names_are_refused_ignoring_case(admin_client, make_category):
    make_category(name="Hardware")
    email = make_category(name="Email")
    assert admin_client.post(C, json={"name": "hardware"}).status_code == 409
    assert admin_client.post(C, json={"name": "  HARDWARE "}).status_code == 409
    assert admin_client.patch(f"{C}/{email.id}", json={"name": "HARDWARE"}).status_code == 409


def test_category_name_rules(admin_client):
    assert admin_client.post(C, json={"name": "   "}).status_code == 422
    assert admin_client.post(C, json={"name": "n" * 101}).status_code == 422


def test_last_active_category_is_protected(admin_client, make_category):
    cat = make_category()
    assert admin_client.post(f"{C}/{cat.id}/deactivate").status_code == 409


def test_categories_cannot_be_deleted(admin_client, make_category):
    cat = make_category()
    assert admin_client.delete(f"{C}/{cat.id}").status_code == 405


def test_deactivated_category_cannot_be_used_for_new_tickets(
    admin_client, employee_client, make_category
):
    make_category(name="Hardware")
    old = make_category(name="Email")
    assert admin_client.post(f"{C}/{old.id}/deactivate").status_code == 200
    names = [c["name"] for c in employee_client.get("/api/employee/categories").json()]
    assert names == ["Hardware"]
    r = employee_client.post(
        "/api/employee/tickets",
        json={"category_id": old.id, "subject": "S", "description": "D"},
    )
    assert r.status_code == 400


# ---------- employee accounts (admin side) ----------


def test_create_employee_rules(admin_client):
    good = {"employee_id": "emp002", "full_name": "  New   Person ", "password": EMPLOYEE_PASSWORD}
    for bad_id in ("ab", "emp 1", "emp;1", "<b>x</b>", "a" * 51):
        assert admin_client.post(E, json={**good, "employee_id": bad_id}).status_code == 422, bad_id
    assert admin_client.post(E, json={**good, "password": "short1"}).status_code == 422
    assert admin_client.post(E, json={**good, "full_name": "   "}).status_code == 422
    r = admin_client.post(E, json=good)
    assert r.status_code == 201
    body = r.json()
    assert body["employee_id"] == "EMP002" and body["full_name"] == "New Person"
    assert "hash" not in r.text.lower()
    assert admin_client.post(E, json=good).status_code == 409
    assert admin_client.post(E, json={**good, "employee_id": "EMP002"}).status_code == 409


def test_employee_reset_password_replaces_it_and_signs_them_out(
    admin_client, employee_client, make_client, db
):
    pk = employee_pk(db)
    assert admin_client.post(f"{E}/{pk}/reset-password",
                             json={"new_password": "short1"}).status_code == 422
    r = admin_client.post(f"{E}/{pk}/reset-password", json={"new_password": "Reset-Pass-789"})
    assert r.status_code == 204
    assert employee_client.get("/api/employee/auth/me").status_code == 401
    assert employee_login(make_client(), password=EMPLOYEE_PASSWORD).status_code == 401
    assert employee_login(make_client(), password="Reset-Pass-789").status_code == 200


def test_employee_deactivation_blocks_access_until_reactivated(
    admin_client, employee_client, make_client, db
):
    pk = employee_pk(db)
    assert admin_client.post(f"{E}/{pk}/deactivate").status_code == 200
    assert employee_client.get("/api/employee/auth/me").status_code == 401
    assert employee_login(make_client()).status_code == 401
    assert admin_client.post(f"{E}/{pk}/activate").status_code == 200
    assert employee_login(make_client()).status_code == 200
