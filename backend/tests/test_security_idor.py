"""Stage 1B: employee A must never reach employee B's data."""
from types import SimpleNamespace

import pytest

from conftest import employee_login
from models import Ticket, TicketAttachment, TicketCategory, TicketComment

BASE = "/api/employee"
FILE = {"file": ("note.txt", b"hello world", "text/plain")}


@pytest.fixture
def world(make_employee, make_client, make_ticket):
    a = make_employee(employee_id="EMP001")
    b = make_employee(employee_id="EMP002")
    ca, cb = make_client(), make_client()
    assert employee_login(ca, "EMP001").status_code == 200
    assert employee_login(cb, "EMP002").status_code == 200
    # High numbers so they never clash with numbers the app generates itself
    ta = make_ticket(a, subject="A ticket", ticket_number="TKT-2026-900001")
    tb = make_ticket(b, subject="B secret ticket", ticket_number="TKT-2026-900002")
    up = cb.post(f"{BASE}/tickets/{tb.ticket_number}/attachments", files=FILE)
    assert up.status_code == 201
    att_b = up.json()["id"]
    # The owner can download it, so a 404 for A really means "blocked"
    own = cb.get(f"{BASE}/tickets/{tb.ticket_number}/attachments/{att_b}/download")
    assert own.status_code == 200
    return SimpleNamespace(a=a, b=b, ca=ca, cb=cb, ta=ta, tb=tb, att_b=att_b)


def test_cannot_read_other_employees_ticket(world):
    r = world.ca.get(f"{BASE}/tickets/{world.tb.ticket_number}")
    assert r.status_code == 404
    assert "secret" not in r.text.lower()


def test_other_ticket_looks_the_same_as_a_missing_ticket(world):
    real = world.ca.get(f"{BASE}/tickets/{world.tb.ticket_number}")
    missing = world.ca.get(f"{BASE}/tickets/TKT-2026-999999")
    assert (real.status_code, real.json()) == (missing.status_code, missing.json())


def test_ticket_list_shows_only_own_tickets(world):
    numbers = [t["ticket_number"] for t in world.ca.get(f"{BASE}/tickets").json()]
    assert numbers == [world.ta.ticket_number]


@pytest.mark.parametrize(
    "method,suffix,kwargs",
    [
        ("GET", "/comments", {}),
        ("POST", "/comments", {"json": {"comment": "hello"}}),
        ("GET", "/attachments", {}),
        ("POST", "/attachments", {"files": FILE}),
    ],
)
def test_cannot_use_other_employees_ticket_sub_resources(world, method, suffix, kwargs):
    r = world.ca.request(
        method, f"{BASE}/tickets/{world.tb.ticket_number}{suffix}", **kwargs
    )
    assert r.status_code == 404


def test_other_employees_data_is_untouched_after_attempts(world, db):
    world.ca.post(
        f"{BASE}/tickets/{world.tb.ticket_number}/comments", json={"comment": "hi"}
    )
    world.ca.post(f"{BASE}/tickets/{world.tb.ticket_number}/attachments", files=FILE)
    assert db.query(TicketComment).filter_by(ticket_id=world.tb.id).count() == 0
    assert db.query(TicketAttachment).filter_by(ticket_id=world.tb.id).count() == 1


@pytest.mark.parametrize("method", ["GET", "DELETE"])
def test_cannot_fetch_or_delete_other_employees_attachment(world, db, method):
    suffix = "/download" if method == "GET" else ""
    r = world.ca.request(
        method,
        f"{BASE}/tickets/{world.tb.ticket_number}/attachments/{world.att_b}{suffix}",
    )
    assert r.status_code == 404
    assert db.query(TicketAttachment).filter_by(id=world.att_b).count() == 1


@pytest.mark.parametrize("method", ["GET", "DELETE"])
def test_attachment_id_does_not_work_under_my_own_ticket(world, db, method):
    """B's attachment id used under A's own ticket number must not match."""
    suffix = "/download" if method == "GET" else ""
    r = world.ca.request(
        method,
        f"{BASE}/tickets/{world.ta.ticket_number}/attachments/{world.att_b}{suffix}",
    )
    assert r.status_code == 404
    assert db.query(TicketAttachment).filter_by(id=world.att_b).count() == 1


def test_cannot_delete_it_support_attachment_on_own_ticket(world, db, make_admin):
    admin = make_admin()
    att = TicketAttachment(
        ticket_id=world.ta.id,
        original_filename="fix.txt",
        storage_path="x/none.txt",
        content_type="text/plain",
        file_size_bytes=3,
        uploader_type="Admin",
        admin_id=admin.id,
    )
    db.add(att)
    db.commit()
    r = world.ca.delete(
        f"{BASE}/tickets/{world.ta.ticket_number}/attachments/{att.id}"
    )
    assert r.status_code == 403
    assert db.query(TicketAttachment).filter_by(id=att.id).count() == 1


def test_ticket_creation_ignores_spoofed_fields(world, db):
    category_id = db.query(TicketCategory).first().id
    r = world.ca.post(
        f"{BASE}/tickets",
        json={
            "category_id": category_id,
            "subject": "Spoof attempt",
            "description": "Trying to set fields I should not control",
            "requested_priority": "Low",
            "employee_id": "EMP002",
            "status": "Closed",
            "priority": "Critical",
            "assigned_to": 1,
        },
    )
    assert r.status_code == 201
    body = r.json()
    assert body["employee_id"] == "EMP001"
    assert body["status"] == "Open"
    assert body["priority"] != "Critical"
    ticket = db.query(Ticket).filter_by(ticket_number=body["ticket_number"]).one()
    assert ticket.employee_id == world.a.id


def test_comment_author_cannot_be_spoofed(world, db):
    r = world.ca.post(
        f"{BASE}/tickets/{world.ta.ticket_number}/comments",
        json={"comment": "hello", "author_type": "Admin", "admin_id": 1,
              "employee_id": world.b.id},
    )
    assert r.status_code == 201
    row = db.query(TicketComment).filter_by(ticket_id=world.ta.id).one()
    assert row.author_type == "Employee"
    assert row.employee_id == world.a.id
    assert row.admin_id is None