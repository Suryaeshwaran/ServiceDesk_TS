import hashlib
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

import admin_auth
from conftest import ADMIN_PASSWORD, CSRF_HEADERS, admin_login
from models import AdminSession, AuditLog

LOGIN = "/api/admin/auth/login"
ME = "/api/admin/auth/me"
LOGOUT = "/api/admin/auth/logout"
GENERIC = "Invalid administrator ID or password"


def audit_actions(db):
    db.expire_all()
    return list(db.scalars(select(AuditLog.action).order_by(AuditLog.id)))


# ---------- login ----------


def test_login_success_returns_profile_and_cookie(client, make_admin):
    make_admin()
    r = admin_login(client)
    assert r.status_code == 200
    body = r.json()
    assert body["admin_id"] == "ADMIN1"
    assert body["role_name"] == "Administrator"
    assert body["last_login_at"] is not None
    assert "password" not in str(body).lower()

    cookie = r.headers["set-cookie"].lower()
    assert "sd_admin_session=" in cookie
    assert "httponly" in cookie
    assert "samesite=lax" in cookie
    assert "path=/" in cookie

    assert client.get(ME).json()["admin_id"] == "ADMIN1"


def test_login_strips_spaces_around_admin_id(client, make_admin):
    make_admin()
    assert admin_login(client, admin_id="  ADMIN1  ").status_code == 200


def test_login_admin_id_is_case_sensitive(client, make_admin):
    make_admin()
    assert admin_login(client, admin_id="admin1").status_code == 401


def test_session_token_is_stored_hashed(client, make_admin, db):
    make_admin()
    r = admin_login(client)
    token = r.cookies.get("sd_admin_session")
    stored = db.scalar(select(AdminSession.token_hash))
    assert stored != token
    assert stored == hashlib.sha256(token.encode()).hexdigest()


def test_login_writes_audit_entry(client, make_admin, db):
    make_admin()
    admin_login(client)
    assert audit_actions(db) == ["login_success"]


@pytest.mark.parametrize(
    "admin_id,password,active,reason",
    [
        ("ADMIN1", "wrong-password", True, "wrong_password"),
        ("NOBODY", ADMIN_PASSWORD, True, "unknown_admin_id"),
        ("ADMIN1", ADMIN_PASSWORD, False, "inactive_account"),
    ],
)
def test_failed_login_is_generic_and_audited(
    client, make_admin, db, admin_id, password, active, reason
):
    make_admin(is_active=active)
    r = admin_login(client, admin_id, password)
    assert r.status_code == 401
    assert r.json()["detail"] == GENERIC  # same message for every failure
    assert "set-cookie" not in r.headers

    db.expire_all()
    entry = db.scalars(select(AuditLog)).one()
    assert entry.action == "login_failed"
    assert entry.details == {"reason": reason}
    assert db.scalar(select(AdminSession.id)) is None  # no session created


def test_login_rejects_empty_and_oversized_password(client, make_admin):
    make_admin()
    assert admin_login(client, password="").status_code == 422
    assert admin_login(client, password="x" * 129).status_code == 422


# ---------- session checks ----------


def test_me_requires_cookie(client):
    assert client.get(ME).status_code == 401


def test_me_rejects_unknown_token(client):
    client.cookies.set("sd_admin_session", "not-a-real-token")
    assert client.get(ME).status_code == 401


def test_expired_session_is_rejected(admin_client, db):
    db.query(AdminSession).update(
        {"expires_at": datetime.now(timezone.utc) - timedelta(minutes=1)}
    )
    db.commit()
    assert admin_client.get(ME).status_code == 401


def test_revoked_session_is_rejected(admin_client, db):
    db.query(AdminSession).update({"revoked_at": datetime.now(timezone.utc)})
    db.commit()
    assert admin_client.get(ME).status_code == 401


def test_deactivated_admin_loses_access_immediately(admin_client, db):
    from models import AdminUser

    db.query(AdminUser).update({"is_active": False})
    db.commit()
    assert admin_client.get(ME).status_code == 401


def test_employee_cookie_does_not_open_admin_endpoints(make_client, make_employee):
    from conftest import employee_login

    make_employee()
    c = make_client()
    assert employee_login(c).status_code == 200
    assert c.get(ME).status_code == 401
    assert c.get("/api/admin/employees").status_code == 401


# ---------- logout ----------


def test_logout_revokes_session_and_clears_cookie(admin_client, db):
    r = admin_client.post(LOGOUT)
    assert r.status_code == 204
    assert "max-age=0" in r.headers["set-cookie"].lower()

    db.expire_all()
    assert db.scalar(select(AdminSession.revoked_at)) is not None
    assert "logout" in audit_actions(db)


def test_old_cookie_stops_working_after_logout(admin_client):
    token = admin_client.cookies.get("sd_admin_session")
    admin_client.post(LOGOUT)
    admin_client.cookies.set("sd_admin_session", token)  # replay the old cookie
    assert admin_client.get(ME).status_code == 401


def test_logout_without_session_still_succeeds(client):
    assert client.post(LOGOUT).status_code == 204


# ---------- CSRF header ----------


def test_write_request_needs_csrf_header(admin_client):
    body = {"employee_id": "NEW001", "full_name": "New Person", "password": "Passw0rd-1"}
    admin_client.headers.pop("X-Requested-With")

    r = admin_client.post("/api/admin/employees", json=body)
    assert r.status_code == 403
    assert r.json()["detail"] == "Invalid request"

    r = admin_client.post("/api/admin/employees", json=body, headers=CSRF_HEADERS)
    assert r.status_code == 201


def test_wrong_csrf_value_is_rejected(admin_client):
    r = admin_client.post(
        "/api/admin/employees",
        json={"employee_id": "NEW001", "full_name": "N", "password": "Passw0rd-1"},
        headers={"X-Requested-With": "something-else"},
    )
    assert r.status_code == 403


def test_read_request_does_not_need_csrf_header(admin_client):
    admin_client.headers.pop("X-Requested-With")
    assert admin_client.get(ME).status_code == 200
    assert admin_client.get("/api/admin/employees").status_code == 200


# ---------- roles ----------


def test_non_administrator_role_is_denied_and_audited(client, make_admin, db):
    make_admin(admin_id="TECH1", role="Technician")
    assert admin_login(client, "TECH1").status_code == 200

    r = client.get("/api/admin/employees")
    assert r.status_code == 403
    assert "permission" in r.json()["detail"]

    db.expire_all()
    entry = db.scalars(
        select(AuditLog).where(AuditLog.action == "access_denied")
    ).one()
    assert entry.details["required_roles"] == ["Administrator"]
    assert entry.details["path"] == "/api/admin/employees"


# ---------- rate limiting ----------


@pytest.fixture
def small_limits(monkeypatch):
    monkeypatch.setattr(admin_auth, "MAX_FAILED_PER_ADMIN_ID", 3)
    monkeypatch.setattr(admin_auth, "MAX_FAILED_PER_IP", 5)


def test_too_many_failures_for_one_admin_id_blocks_login(
    client, make_admin, small_limits, db
):
    make_admin()
    for _ in range(3):
        assert admin_login(client, password="wrong-pass").status_code == 401

    r = admin_login(client, password="wrong-pass")
    assert r.status_code == 429
    assert int(r.headers["retry-after"]) >= 1

    # Even the correct password is refused while the limit is active
    assert admin_login(client).status_code == 429

    db.expire_all()
    entry = db.scalars(
        select(AuditLog).where(AuditLog.action == "login_rate_limited")
    ).first()
    assert entry.details == {"blocked_by": ["admin_id"]}


def test_limit_for_one_admin_id_does_not_block_another(client, make_admin, small_limits):
    make_admin()
    make_admin(admin_id="ADMIN2")
    for _ in range(3):
        admin_login(client, password="wrong-pass")
    assert admin_login(client).status_code == 429
    assert admin_login(client, admin_id="ADMIN2").status_code == 200


def test_too_many_failures_from_one_ip_blocks_everyone(
    client, make_admin, small_limits, db
):
    make_admin()
    for i in range(5):  # five different IDs, so the per-ID limit is not hit
        assert admin_login(client, admin_id=f"GHOST{i}").status_code == 401

    assert admin_login(client).status_code == 429  # a real admin, right password
    db.expire_all()
    entry = db.scalars(
        select(AuditLog).where(AuditLog.action == "login_rate_limited")
    ).one()
    assert entry.details == {"blocked_by": ["ip"]}


def test_old_failures_do_not_count(client, make_admin, small_limits, db):
    make_admin()
    for _ in range(3):
        admin_login(client, password="wrong-pass")
    db.query(AuditLog).update(
        {"created_at": datetime.now(timezone.utc) - timedelta(hours=1)}
    )
    db.commit()
    assert admin_login(client).status_code == 200
