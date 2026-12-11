from sqlalchemy import select

from conftest import admin_login, employee_login
from models import AuditLog, TicketCategory

BASE = "/api/admin/categories"


def audits(db, action):
    db.expire_all()
    return db.scalars(
        select(AuditLog).where(AuditLog.action == action).order_by(AuditLog.id)
    ).all()


def is_active(db, category_id):
    db.expire_all()
    return db.get(TicketCategory, category_id).is_active


# ---------- access ----------


def test_list_needs_admin_login(client):
    assert client.get(BASE).status_code == 401


def test_employee_cannot_use_admin_categories(make_client, make_employee, make_category):
    # make_client is needed for the employee's own cookie jar
    make_category()
    make_employee()
    c = make_client()
    assert employee_login(c).status_code == 200
    assert c.get(BASE).status_code in (401, 403)
    assert c.post(BASE, json={"name": "Nope"}).status_code in (401, 403)


def test_write_without_csrf_header_is_refused(make_client, make_admin):
    # make_client(csrf=False) sends no X-Requested-With header
    make_admin()
    c = make_client(csrf=False)
    assert admin_login(c).status_code == 200
    assert c.post(BASE, json={"name": "Nope"}).status_code == 403


# ---------- create ----------


def test_create_category_is_active_and_audited(admin_client, db):
    r = admin_client.post(BASE, json={"name": "Telephony", "description": "Desk phones"})
    assert r.status_code == 201
    body = r.json()
    assert body["name"] == "Telephony"
    assert body["description"] == "Desk phones"
    assert body["is_active"] is True
    assert body["ticket_count"] == 0

    rows = audits(db, "category_created")
    assert len(rows) == 1
    assert rows[0].entity_type == "ticket_category"
    assert rows[0].entity_id == str(body["id"])


def test_name_must_be_unique_ignoring_case(admin_client, make_category):
    make_category(name="Hardware")
    r = admin_client.post(BASE, json={"name": "hardware"})
    assert r.status_code == 409
    assert "already exists" in r.json()["detail"]


# ---------- update ----------


def test_rename_is_audited_with_old_and_new_value(admin_client, make_category, db):
    cat = make_category(name="Hardware")
    r = admin_client.patch(f"{BASE}/{cat.id}", json={"name": "Hardware Devices"})
    assert r.status_code == 200
    assert r.json()["name"] == "Hardware Devices"

    rows = audits(db, "category_updated")
    assert len(rows) == 1
    assert rows[0].details["name"] == {"from": "Hardware", "to": "Hardware Devices"}


def test_same_name_is_not_a_conflict_and_writes_no_audit(admin_client, make_category, db):
    cat = make_category(name="Hardware")
    r = admin_client.patch(f"{BASE}/{cat.id}", json={"name": "Hardware"})
    assert r.status_code == 200
    assert audits(db, "category_updated") == []


def test_rename_to_another_categorys_name_is_refused(admin_client, make_category):
    make_category(name="Hardware")
    other = make_category(name="Software")
    r = admin_client.patch(f"{BASE}/{other.id}", json={"name": "HARDWARE"})
    assert r.status_code == 409


def test_null_name_is_refused(admin_client, make_category):
    cat = make_category(name="Hardware")
    r = admin_client.patch(f"{BASE}/{cat.id}", json={"name": None})
    assert r.status_code == 422


def test_empty_description_clears_it(admin_client, make_category):
    cat = make_category(name="Hardware")
    admin_client.patch(f"{BASE}/{cat.id}", json={"description": "Laptops and desktops"})
    r = admin_client.patch(f"{BASE}/{cat.id}", json={"description": ""})
    assert r.status_code == 200
    assert r.json()["description"] is None


def test_unknown_category_is_404(admin_client):
    assert admin_client.patch(f"{BASE}/9999", json={"name": "X"}).status_code == 404
    assert admin_client.post(f"{BASE}/9999/deactivate").status_code == 404
    assert admin_client.post(f"{BASE}/9999/reactivate").status_code == 404


# ---------- deactivate / reactivate ----------


def test_last_active_category_cannot_be_deactivated(admin_client, make_category, db):
    cat = make_category(name="Hardware")
    r = admin_client.post(f"{BASE}/{cat.id}/deactivate")
    assert r.status_code == 409
    assert "at least one" in r.json()["detail"].lower()
    assert is_active(db, cat.id) is True
    assert audits(db, "category_deactivated") == []


def test_deactivate_one_of_two_is_audited(admin_client, make_category, db):
    a = make_category(name="Hardware")
    make_category(name="Software")
    r = admin_client.post(f"{BASE}/{a.id}/deactivate")
    assert r.status_code == 200
    assert r.json()["is_active"] is False
    assert is_active(db, a.id) is False
    assert len(audits(db, "category_deactivated")) == 1


def test_deactivating_twice_is_harmless(admin_client, make_category, db):
    a = make_category(name="Hardware")
    make_category(name="Software")
    admin_client.post(f"{BASE}/{a.id}/deactivate")
    r = admin_client.post(f"{BASE}/{a.id}/deactivate")
    assert r.status_code == 200
    assert len(audits(db, "category_deactivated")) == 1


def test_reactivate_is_audited_and_idempotent(admin_client, make_category, db):
    a = make_category(name="Hardware")
    make_category(name="Software")
    admin_client.post(f"{BASE}/{a.id}/deactivate")

    r = admin_client.post(f"{BASE}/{a.id}/reactivate")
    assert r.status_code == 200
    assert r.json()["is_active"] is True
    assert len(audits(db, "category_reactivated")) == 1

    admin_client.post(f"{BASE}/{a.id}/reactivate")
    assert len(audits(db, "category_reactivated")) == 1


def test_deactivated_category_keeps_its_tickets(admin_client, make_category, make_ticket, make_employee):
    emp = make_employee()
    a = make_category(name="Hardware")
    make_category(name="Software")
    make_ticket(emp, category=a)

    admin_client.post(f"{BASE}/{a.id}/deactivate")
    rows = {row["id"]: row for row in admin_client.get(BASE).json()}
    assert rows[a.id]["is_active"] is False
    assert rows[a.id]["ticket_count"] == 1


# ---------- list ----------


def test_list_shows_ticket_counts_in_id_order(admin_client, make_category, make_ticket, make_employee):
    emp = make_employee()
    a = make_category(name="Hardware")
    b = make_category(name="Software")
    make_ticket(emp, category=b)
    make_ticket(emp, category=b)

    rows = admin_client.get(BASE).json()
    assert [r["id"] for r in rows] == [a.id, b.id]
    assert [r["ticket_count"] for r in rows] == [0, 2]
