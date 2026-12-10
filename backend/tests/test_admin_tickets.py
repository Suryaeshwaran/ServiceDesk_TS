from datetime import datetime

import pytest
from sqlalchemy import select

from conftest import admin_login
from models import AdminUser, AuditLog, Employee, Ticket, TicketHistory
from ticket_rules import ACTIVE_STATUSES, ALLOWED_STATUS_TRANSITIONS, STATUSES

BASE = "/api/admin/tickets"


def numbers(response):
    return [t["ticket_number"] for t in response.json()["items"]]


def history(db, ticket):
    db.expire_all()
    return db.scalars(
        select(TicketHistory)
        .where(TicketHistory.ticket_id == ticket.id)
        .order_by(TicketHistory.id)
    ).all()


def audit(db, action):
    db.expire_all()
    return db.scalars(
        select(AuditLog).where(AuditLog.action == action).order_by(AuditLog.id)
    ).all()


@pytest.fixture
def emp(make_employee):
    return make_employee("EMP001", full_name="Alpha Kumar")


# ---------- access ----------


def test_endpoints_need_admin_login(client, emp, make_ticket):
    t = make_ticket(emp)
    assert client.get(BASE).status_code == 401
    assert client.get(f"{BASE}/{t.ticket_number}").status_code == 401
    assert client.patch(f"{BASE}/{t.ticket_number}/priority", json={"priority": "High"}).status_code == 401


def test_employee_session_cannot_use_admin_tickets(employee_client):
    assert employee_client.get(BASE).status_code == 401


def test_non_administrator_is_denied(client, make_admin, emp, make_ticket):
    make_admin(admin_id="TECH1", role="Technician")
    t = make_ticket(emp)
    admin_login(client, "TECH1")
    assert client.get(BASE).status_code == 403
    assert client.get(f"{BASE}/{t.ticket_number}").status_code == 403
    assert client.patch(f"{BASE}/{t.ticket_number}/status", json={"status": "Pending"}).status_code == 403


def test_updates_need_csrf_header(admin_client, emp, make_ticket):
    t = make_ticket(emp)
    admin_client.headers.pop("X-Requested-With")
    for path, body in (
        ("priority", {"priority": "High"}),
        ("status", {"status": "Pending"}),
        ("assignment", {"assigned_admin_id": None}),
    ):
        assert admin_client.patch(f"{BASE}/{t.ticket_number}/{path}", json=body).status_code == 403


# ---------- list: paging, order, filters ----------


def test_list_is_paged_newest_first(admin_client, emp, make_ticket):
    made = [make_ticket(emp, subject=f"S{i}") for i in range(5)]
    r = admin_client.get(BASE, params={"page_size": 2})
    body = r.json()
    assert body["total"] == 5 and body["page"] == 1 and body["page_size"] == 2
    assert numbers(r) == [made[4].ticket_number, made[3].ticket_number]

    r3 = admin_client.get(BASE, params={"page_size": 2, "page": 3})
    assert numbers(r3) == [made[0].ticket_number]
    assert admin_client.get(BASE, params={"page": 9}).json()["items"] == []


@pytest.mark.parametrize(
    "params",
    [{"page": 0}, {"page_size": 0}, {"page_size": 101}, {"status": "Bogus"},
     {"priority": "Urgent"}, {"category_id": 0}, {"assignee": "abc"}],
)
def test_list_rejects_bad_parameters(admin_client, params):
    assert admin_client.get(BASE, params=params).status_code == 422


def test_list_item_fields(admin_client, emp, make_ticket):
    make_ticket(emp)
    item = admin_client.get(BASE).json()["items"][0]
    assert item["employee_id"] == "EMP001"
    assert item["employee_name"] == "Alpha Kumar"
    assert item["category_name"] == "Hardware"
    assert item["assigned_admin_id"] is None and item["assigned_admin_name"] is None


def test_filter_by_status_and_active(admin_client, emp, make_ticket):
    tickets = {s: make_ticket(emp, status=s) for s in STATUSES}
    only = admin_client.get(BASE, params={"status": "Resolved"})
    assert numbers(only) == [tickets["Resolved"].ticket_number]

    active = set(numbers(admin_client.get(BASE, params={"status": "Active"})))
    assert active == {tickets[s].ticket_number for s in ACTIVE_STATUSES}


def test_filter_by_priority_and_category(admin_client, emp, make_ticket, make_category):
    hw = make_category("Hardware")
    sw = make_category("Software")
    a = make_ticket(emp, hw, priority="High")
    b = make_ticket(emp, sw, priority="Low")
    assert numbers(admin_client.get(BASE, params={"priority": "High"})) == [a.ticket_number]
    assert numbers(admin_client.get(BASE, params={"category_id": sw.id})) == [b.ticket_number]


def test_filter_by_assignee(admin_client, emp, make_ticket, make_admin, db):
    me = db.scalar(select(AdminUser).where(AdminUser.admin_id == "ADMIN1"))
    other = make_admin("ADMIN2", full_name="Second Admin")
    mine = make_ticket(emp, assigned_to=me.id)
    theirs = make_ticket(emp, assigned_to=other.id)
    free = make_ticket(emp)

    def got(value):
        return set(numbers(admin_client.get(BASE, params={"assignee": value})))

    assert got("me") == {mine.ticket_number}
    assert got("unassigned") == {free.ticket_number}
    assert got(str(other.id)) == {theirs.ticket_number}
    assert got("any") == {mine.ticket_number, theirs.ticket_number, free.ticket_number}
    assert set(numbers(admin_client.get(BASE))) == got("any")


def test_search(admin_client, make_employee, make_ticket):
    alpha = make_employee("EMP001", full_name="Alpha Kumar")
    bravo = make_employee("EMP777", full_name="Bravo Singh")
    t1 = make_ticket(alpha, subject="Printer jam")
    t2 = make_ticket(bravo, subject="VPN down")

    def q(term):
        return set(numbers(admin_client.get(BASE, params={"q": term})))

    assert q("printer") == {t1.ticket_number}  # subject, any case
    assert q("emp777") == {t2.ticket_number}  # employee id
    assert q("bravo") == {t2.ticket_number}  # employee name
    assert q(t1.ticket_number) == {t1.ticket_number}  # ticket number
    assert q("   ") == {t1.ticket_number, t2.ticket_number}  # blank = no filter
    assert q("nothing-matches") == set()


def test_search_treats_percent_and_underscore_literally(admin_client, emp, make_ticket):
    a = make_ticket(emp, subject="Disk 100% full")
    make_ticket(emp, subject="Disk 100 full")
    b = make_ticket(emp, subject="file_name issue")
    make_ticket(emp, subject="fileXname issue")

    def q(term):
        return set(numbers(admin_client.get(BASE, params={"q": term})))

    assert q("100%") == {a.ticket_number}
    assert q("file_name") == {b.ticket_number}
    assert q("%") == {a.ticket_number}


def test_filters_combine_with_search_and_total(admin_client, emp, make_ticket):
    make_ticket(emp, subject="Printer one", status="Open")
    make_ticket(emp, subject="Printer two", status="Closed")
    make_ticket(emp, subject="VPN", status="Open")
    r = admin_client.get(BASE, params={"q": "printer", "status": "Open"})
    assert r.json()["total"] == 1


# ---------- detail ----------


def test_detail(admin_client, emp, make_ticket):
    t = make_ticket(emp, status="Open")
    r = admin_client.get(f"{BASE}/{t.ticket_number.lower()}")
    assert r.status_code == 200
    body = r.json()
    assert body["employee_id"] == "EMP001"
    assert body["allowed_next_statuses"] == list(ALLOWED_STATUS_TRANSITIONS["Open"])
    assert body["history"] == []


def test_detail_unknown_ticket(admin_client):
    assert admin_client.get(f"{BASE}/TKT-2026-999999").status_code == 404


def test_closed_ticket_has_no_next_statuses(admin_client, emp, make_ticket):
    t = make_ticket(emp, status="Closed")
    assert admin_client.get(f"{BASE}/{t.ticket_number}").json()["allowed_next_statuses"] == []


# ---------- assignment ----------


def test_assign_reassign_unassign(admin_client, emp, make_ticket, make_admin, db):
    me = db.scalar(select(AdminUser).where(AdminUser.admin_id == "ADMIN1"))
    other = make_admin("ADMIN2", full_name="Second Admin")
    t = make_ticket(emp)
    url = f"{BASE}/{t.ticket_number}/assignment"

    r = admin_client.patch(url, json={"assigned_admin_id": me.id})
    assert r.status_code == 200
    assert r.json()["assigned_admin_id"] == me.id
    assert r.json()["assigned_admin_name"] == "Test Admin"

    r = admin_client.patch(url, json={"assigned_admin_id": other.id})
    assert r.json()["assigned_admin_id"] == other.id

    r = admin_client.patch(url, json={"assigned_admin_id": None})
    assert r.json()["assigned_admin_id"] is None

    rows = history(db, t)
    assert [h.action for h in rows] == ["assigned", "reassigned", "unassigned"]
    assert rows[0].old_value is None and rows[0].new_value == "Test Admin (ADMIN1)"
    assert rows[1].old_value == "Test Admin (ADMIN1)" and rows[1].new_value == "Second Admin (ADMIN2)"
    assert rows[2].new_value is None
    assert all(h.actor_type == "Admin" and h.admin_id == me.id for h in rows)
    assert len(audit(db, "ticket_assigned")) == 3


def test_assigning_the_same_admin_changes_nothing(admin_client, emp, make_ticket, db):
    me = db.scalar(select(AdminUser).where(AdminUser.admin_id == "ADMIN1"))
    t = make_ticket(emp, assigned_to=me.id)
    r = admin_client.patch(f"{BASE}/{t.ticket_number}/assignment", json={"assigned_admin_id": me.id})
    assert r.status_code == 200
    assert history(db, t) == []
    assert audit(db, "ticket_assigned") == []


def test_assign_rejects_inactive_unknown_and_missing_value(
    admin_client, emp, make_ticket, make_admin
):
    gone = make_admin("ADMIN3", is_active=False)
    t = make_ticket(emp)
    url = f"{BASE}/{t.ticket_number}/assignment"
    assert admin_client.patch(url, json={"assigned_admin_id": gone.id}).status_code == 400
    assert admin_client.patch(url, json={"assigned_admin_id": 9999}).status_code == 400
    assert admin_client.patch(url, json={"assigned_admin_id": 0}).status_code == 422
    assert admin_client.patch(url, json={}).status_code == 422  # null must be explicit


def test_assign_unknown_ticket_and_closed_ticket(admin_client, emp, make_ticket):
    assert admin_client.patch(f"{BASE}/TKT-2026-999999/assignment", json={"assigned_admin_id": None}).status_code == 404
    t = make_ticket(emp, status="Closed")
    r = admin_client.patch(f"{BASE}/{t.ticket_number}/assignment", json={"assigned_admin_id": None})
    assert r.status_code == 409


# ---------- priority ----------


def test_change_priority(admin_client, emp, make_ticket, db):
    t = make_ticket(emp, priority="Medium", requested_priority="Medium")
    r = admin_client.patch(f"{BASE}/{t.ticket_number}/priority", json={"priority": "Critical"})
    assert r.status_code == 200
    assert r.json()["priority"] == "Critical"
    assert r.json()["requested_priority"] == "Medium"  # the employee's request is kept

    (h,) = history(db, t)
    assert (h.action, h.field_name, h.old_value, h.new_value) == (
        "priority_changed", "priority", "Medium", "Critical",
    )
    assert audit(db, "ticket_priority_changed")[0].details == {"from": "Medium", "to": "Critical"}


def test_same_priority_changes_nothing(admin_client, emp, make_ticket, db):
    t = make_ticket(emp, priority="High")
    assert admin_client.patch(f"{BASE}/{t.ticket_number}/priority", json={"priority": "High"}).status_code == 200
    assert history(db, t) == []


def test_priority_validation_and_closed(admin_client, emp, make_ticket):
    t = make_ticket(emp)
    assert admin_client.patch(f"{BASE}/{t.ticket_number}/priority", json={"priority": "Urgent"}).status_code == 422
    closed = make_ticket(emp, status="Closed")
    assert admin_client.patch(f"{BASE}/{closed.ticket_number}/priority", json={"priority": "High"}).status_code == 409
    assert admin_client.patch(f"{BASE}/TKT-2026-999999/priority", json={"priority": "High"}).status_code == 404


# ---------- status ----------


def set_status(c, t, status, **extra):
    return c.patch(f"{BASE}/{t.ticket_number}/status", json={"status": status, **extra})


ALL_PAIRS = [(a, b) for a in STATUSES for b in STATUSES]


@pytest.mark.parametrize("old,new", ALL_PAIRS)
def test_status_transition_rules(admin_client, emp, make_ticket, old, new):
    t = make_ticket(emp, status=old)
    extra = {"resolution_notes": "Fixed it"} if new == "Resolved" else {}
    r = set_status(admin_client, t, new, **extra)
    if new in ALLOWED_STATUS_TRANSITIONS[old]:
        assert r.status_code == 200, r.text
        assert r.json()["status"] == new
    else:
        assert r.status_code == 409
        assert r.json()["detail"] == f"Cannot change status from {old} to {new}"


def test_plain_status_change_writes_history_and_audit(admin_client, emp, make_ticket, db):
    t = make_ticket(emp)
    set_status(admin_client, t, "In Progress")
    (h,) = history(db, t)
    assert (h.action, h.old_value, h.new_value) == ("status_changed", "Open", "In Progress")
    assert audit(db, "ticket_status_changed")[0].details == {"from": "Open", "to": "In Progress"}


def test_resolving_needs_notes(admin_client, emp, make_ticket, db):
    t = make_ticket(emp)
    assert set_status(admin_client, t, "Resolved").status_code == 422
    assert set_status(admin_client, t, "Resolved", resolution_notes="   ").status_code == 422
    assert history(db, t) == []


def test_notes_only_allowed_when_resolving(admin_client, emp, make_ticket):
    t = make_ticket(emp)
    r = set_status(admin_client, t, "In Progress", resolution_notes="not yet")
    assert r.status_code == 422
    assert "only be set when resolving" in r.json()["detail"]


def test_resolve_records_notes_time_and_two_history_rows(admin_client, emp, make_ticket, db):
    t = make_ticket(emp, status="In Progress")
    r = set_status(admin_client, t, "Resolved", resolution_notes="  Replaced the toner  ")
    body = r.json()
    assert body["status"] == "Resolved"
    assert body["resolution_notes"] == "Replaced the toner"
    assert body["resolved_at"] is not None
    assert body["closed_at"] is None
    assert body["allowed_next_statuses"] == ["Closed", "In Progress"]

    rows = history(db, t)
    assert [(h.action, h.field_name) for h in rows] == [
        ("resolved", "status"),
        ("resolution_recorded", "resolution_notes"),
    ]
    assert rows[1].new_value == "Replaced the toner"


def test_reopen_clears_resolution(admin_client, emp, make_ticket, db):
    t = make_ticket(emp)
    set_status(admin_client, t, "Resolved", resolution_notes="Done")
    r = set_status(admin_client, t, "In Progress")
    body = r.json()
    assert body["status"] == "In Progress"
    assert body["resolution_notes"] is None
    assert body["resolved_at"] is None
    assert body["closed_at"] is None
    assert [h.action for h in history(db, t)][-1] == "reopened"


def test_close_sets_closed_time_and_is_final(admin_client, emp, make_ticket):
    t = make_ticket(emp)
    set_status(admin_client, t, "Resolved", resolution_notes="Done")
    r = set_status(admin_client, t, "Closed")
    assert r.status_code == 200
    assert r.json()["closed_at"] is not None
    assert r.json()["resolved_at"] is not None  # kept
    assert datetime.fromisoformat(r.json()["closed_at"])

    for target in STATUSES:
        assert set_status(admin_client, t, target, **({"resolution_notes": "x"} if target == "Resolved" else {})).status_code == 409


def test_status_validation_and_unknown_ticket(admin_client, emp, make_ticket):
    t = make_ticket(emp)
    assert admin_client.patch(f"{BASE}/{t.ticket_number}/status", json={"status": "Done"}).status_code == 422
    assert admin_client.patch(f"{BASE}/{t.ticket_number}/status", json={}).status_code == 422
    assert admin_client.patch(f"{BASE}/TKT-2026-999999/status", json={"status": "Pending"}).status_code == 404
