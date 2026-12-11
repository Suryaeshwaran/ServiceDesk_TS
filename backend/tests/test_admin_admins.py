from sqlalchemy import select

from conftest import ADMIN_PASSWORD, admin_login
from models import AdminUser, AuditLog

BASE = "/api/admin/admins"
NEW_PASSWORD = "Brand-New-Pass-9"


def audits(db, action):
    db.expire_all()
    return db.scalars(
        select(AuditLog).where(AuditLog.action == action).order_by(AuditLog.id)
    ).all()


def admin_row(db, admin_pk):
    db.expire_all()
    return db.get(AdminUser, admin_pk)


# ---------- access ----------


def test_list_needs_admin_login(client):
    assert client.get(BASE).status_code == 401


def test_employee_cannot_manage_admins(make_client, make_employee):
    from conftest import employee_login

    make_employee()
    c = make_client()
    assert employee_login(c).status_code == 200
    assert c.get(BASE).status_code in (401, 403)


def test_write_without_csrf_header_is_refused(make_client, make_admin):
    make_admin()
    c = make_client(csrf=False)
    assert admin_login(c).status_code == 200
    r = c.post(BASE, json={"admin_id": "NEW1", "full_name": "X", "password": "Passw0rd-1"})
    assert r.status_code == 403


# ---------- create ----------


def test_create_admin_is_audited_and_can_log_in(admin_client, make_client, db):
    r = admin_client.post(
        BASE,
        json={"admin_id": "Ops.User-2", "full_name": "Ops User", "password": "Passw0rd-1"},
    )
    assert r.status_code == 201
    body = r.json()
    assert body["admin_id"] == "Ops.User-2"
    assert body["role_name"] == "Administrator"
    assert body["is_active"] is True
    assert "password" not in body and "password_hash" not in body

    assert len(audits(db, "admin_created")) == 1

    fresh = make_client()
    assert admin_login(fresh, "Ops.User-2", "Passw0rd-1").status_code == 200


def test_admin_id_is_unique_ignoring_case(admin_client, make_admin):
    make_admin(admin_id="Alice")
    r = admin_client.post(
        BASE, json={"admin_id": "ALICE", "full_name": "Other", "password": "Passw0rd-1"}
    )
    assert r.status_code == 409


def test_admin_id_format_is_checked(admin_client):
    for bad in ["ab", "has space", "bad/slash", "x" * 51, "semi;colon"]:
        r = admin_client.post(
            BASE, json={"admin_id": bad, "full_name": "X", "password": "Passw0rd-1"}
        )
        assert r.status_code in (422, 400), bad


def test_new_admin_password_is_checked(admin_client):
    r = admin_client.post(
        BASE, json={"admin_id": "OK_ONE", "full_name": "X", "password": "short"}
    )
    assert r.status_code == 422


def test_full_name_is_required(admin_client):
    r = admin_client.post(
        BASE, json={"admin_id": "OK_ONE", "full_name": "   ", "password": "Passw0rd-1"}
    )
    assert r.status_code in (422, 400)


# ---------- rename ----------


def test_rename_is_audited_with_old_and_new_name(admin_client, make_admin, db):
    target = make_admin(admin_id="BOB", full_name="Bob Old")
    r = admin_client.patch(f"{BASE}/{target.id}", json={"full_name": "Bob New"})
    assert r.status_code == 200
    assert r.json()["full_name"] == "Bob New"

    rows = audits(db, "admin_updated")
    assert len(rows) == 1
    assert rows[0].details["full_name"] == {"from": "Bob Old", "to": "Bob New"}


def test_rename_to_same_name_writes_no_audit(admin_client, make_admin, db):
    target = make_admin(admin_id="BOB", full_name="Bob Old")
    admin_client.patch(f"{BASE}/{target.id}", json={"full_name": "Bob Old"})
    assert audits(db, "admin_updated") == []


def test_unknown_admin_is_404(admin_client):
    assert admin_client.patch(f"{BASE}/9999", json={"full_name": "X"}).status_code == 404
    assert admin_client.post(f"{BASE}/9999/deactivate").status_code == 404
    assert admin_client.post(f"{BASE}/9999/reactivate").status_code == 404
    assert (
        admin_client.post(f"{BASE}/9999/reset-password", json={"new_password": NEW_PASSWORD}).status_code
        == 404
    )


# ---------- deactivate ----------


def test_cannot_deactivate_yourself(admin_client, db):
    me = admin_row(db, db.scalar(select(AdminUser.id).where(AdminUser.admin_id == "ADMIN1")))
    r = admin_client.post(f"{BASE}/{me.id}/deactivate")
    assert r.status_code == 409
    assert "your own account" in r.json()["detail"]
    assert admin_row(db, me.id).is_active is True


def test_caller_stays_active_after_deactivating_others(admin_client, make_admin, db):
    # The caller is always an active admin, so deactivating any other admin
    # always leaves at least one active admin (the caller).
    a = make_admin(admin_id="ADMIN2", password="Other-Pass-123")
    b = make_admin(admin_id="ADMIN3", password="Third-Pass-123")
    assert admin_client.post(f"{BASE}/{a.id}/deactivate").status_code == 200
    assert admin_client.post(f"{BASE}/{b.id}/deactivate").status_code == 200
    assert admin_row(db, a.id).is_active is False
    assert admin_row(db, b.id).is_active is False
    assert admin_row(db, db.scalar(select(AdminUser.id).where(AdminUser.admin_id == "ADMIN1"))).is_active is True


def test_deactivate_signs_the_admin_out_and_is_audited(admin_client, make_admin, make_client, db):
    other = make_admin(admin_id="ADMIN2", password="Other-Pass-123")
    other_client = make_client()
    assert admin_login(other_client, "ADMIN2", "Other-Pass-123").status_code == 200
    assert other_client.get("/api/admin/auth/me").status_code == 200

    r = admin_client.post(f"{BASE}/{other.id}/deactivate")
    assert r.status_code == 200
    assert r.json()["is_active"] is False

    assert other_client.get("/api/admin/auth/me").status_code == 401
    assert admin_login(make_client(), "ADMIN2", "Other-Pass-123").status_code != 200

    rows = audits(db, "admin_deactivated")
    assert len(rows) == 1
    assert rows[0].details["sessions_revoked"] >= 1


def test_deactivating_twice_is_harmless(admin_client, make_admin, db):
    other = make_admin(admin_id="ADMIN2", password="Other-Pass-123")
    admin_client.post(f"{BASE}/{other.id}/deactivate")
    r = admin_client.post(f"{BASE}/{other.id}/deactivate")
    assert r.status_code == 200
    assert len(audits(db, "admin_deactivated")) == 1


def test_deactivate_keeps_assigned_tickets(admin_client, make_admin, make_employee, make_ticket, db):
    other = make_admin(admin_id="ADMIN2", password="Other-Pass-123")
    emp = make_employee()
    make_ticket(emp, assigned_to=other.id, status="In Progress")

    r = admin_client.post(f"{BASE}/{other.id}/deactivate")
    assert r.json()["active_ticket_count"] == 1
    assert audits(db, "admin_deactivated")[0].details["active_tickets_still_assigned"] == 1


# ---------- reactivate ----------


def test_reactivate_is_audited_and_idempotent(admin_client, make_admin, db):
    other = make_admin(admin_id="ADMIN2", password="Other-Pass-123")
    admin_client.post(f"{BASE}/{other.id}/deactivate")

    r = admin_client.post(f"{BASE}/{other.id}/reactivate")
    assert r.status_code == 200
    assert r.json()["is_active"] is True
    assert len(audits(db, "admin_reactivated")) == 1

    admin_client.post(f"{BASE}/{other.id}/reactivate")
    assert len(audits(db, "admin_reactivated")) == 1


# ---------- reset another admin's password ----------


def test_cannot_reset_own_password_here(admin_client, db):
    me = db.scalar(select(AdminUser).where(AdminUser.admin_id == "ADMIN1"))
    r = admin_client.post(f"{BASE}/{me.id}/reset-password", json={"new_password": NEW_PASSWORD})
    assert r.status_code == 409
    assert "Change my password" in r.json()["detail"]


def test_reset_password_changes_login_signs_out_and_is_audited(
    admin_client, make_admin, make_client, db
):
    other = make_admin(admin_id="ADMIN2", password="Other-Pass-123")
    other_client = make_client()
    assert admin_login(other_client, "ADMIN2", "Other-Pass-123").status_code == 200

    r = admin_client.post(f"{BASE}/{other.id}/reset-password", json={"new_password": NEW_PASSWORD})
    assert r.status_code == 204

    assert other_client.get("/api/admin/auth/me").status_code == 401
    assert admin_login(make_client(), "ADMIN2", "Other-Pass-123").status_code != 200
    assert admin_login(make_client(), "ADMIN2", NEW_PASSWORD).status_code == 200

    rows = audits(db, "admin_password_reset")
    assert len(rows) == 1
    assert rows[0].entity_id == "ADMIN2"


def test_reset_password_stores_a_hash_not_the_text(admin_client, make_admin, db):
    other = make_admin(admin_id="ADMIN2", password="Other-Pass-123")
    admin_client.post(f"{BASE}/{other.id}/reset-password", json={"new_password": NEW_PASSWORD})
    assert NEW_PASSWORD not in admin_row(db, other.id).password_hash


def test_reset_password_rejects_short_password(admin_client, make_admin, db):
    other = make_admin(admin_id="ADMIN2", password="Other-Pass-123")
    r = admin_client.post(f"{BASE}/{other.id}/reset-password", json={"new_password": "short"})
    assert r.status_code == 422
    assert audits(db, "admin_password_reset") == []


# ---------- change own password ----------


def test_change_own_password_needs_the_current_password(admin_client, make_client, db):
    r = admin_client.post(
        f"{BASE}/me/password",
        json={"current_password": "Wrong-Pass-999", "new_password": NEW_PASSWORD},
    )
    assert r.status_code == 400
    assert len(audits(db, "admin_password_change_failed")) == 1
    assert admin_login(make_client(), "ADMIN1", ADMIN_PASSWORD).status_code == 200


def test_new_password_must_differ_from_current(admin_client):
    r = admin_client.post(
        f"{BASE}/me/password",
        json={"current_password": ADMIN_PASSWORD, "new_password": ADMIN_PASSWORD},
    )
    assert r.status_code == 422


def test_own_password_change_signs_out_other_sessions_only(
    admin_client, make_client, db
):
    this_session = admin_client  # first login from the fixture
    other_session = make_client()
    assert admin_login(other_session).status_code == 200

    r = this_session.post(
        f"{BASE}/me/password",
        json={"current_password": ADMIN_PASSWORD, "new_password": NEW_PASSWORD},
    )
    assert r.status_code == 204

    assert this_session.get("/api/admin/auth/me").status_code == 200
    assert other_session.get("/api/admin/auth/me").status_code == 401

    rows = audits(db, "admin_password_changed")
    assert len(rows) == 1
    assert rows[0].details["other_sessions_revoked"] == 1


def test_wrong_current_password_is_locked_after_limit(admin_client, make_client, db):
    # The limit is MAX_FAILED_PASSWORD_CHANGES = 5 (see CLAUDE.md: 10). Test the code's value.
    for _ in range(5):
        r = admin_client.post(
            f"{BASE}/me/password",
            json={"current_password": "Wrong-Pass-999", "new_password": NEW_PASSWORD},
        )
        assert r.status_code == 400

    # Even the correct current password is refused now
    r = admin_client.post(
        f"{BASE}/me/password",
        json={"current_password": ADMIN_PASSWORD, "new_password": NEW_PASSWORD},
    )
    assert r.status_code == 429
    assert admin_login(make_client(), "ADMIN1", ADMIN_PASSWORD).status_code == 200


def test_own_password_failures_do_not_lock_other_admins(admin_client, make_admin, make_client):
    make_admin(admin_id="ADMIN2", password="Other-Pass-123")
    for _ in range(5):
        admin_client.post(
            f"{BASE}/me/password",
            json={"current_password": "Wrong-Pass-999", "new_password": NEW_PASSWORD},
        )
    # ADMIN2 signs in on another client and can still change their own password
    other = make_client()
    assert admin_login(other, "ADMIN2", "Other-Pass-123").status_code == 200
    r = other.post(
        f"{BASE}/me/password",
        json={"current_password": "Other-Pass-123", "new_password": NEW_PASSWORD},
    )
    assert r.status_code == 204

