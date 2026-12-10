from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

import employee_auth
from conftest import (
    CSRF_HEADERS,
    EMPLOYEE_PASSWORD,
    admin_login,
    employee_login,
)
from models import Employee, EmployeeSession, AuditLog

LOGIN = "/api/employee/auth/login"
ME = "/api/employee/auth/me"
LOGOUT = "/api/employee/auth/logout"
CHANGE = "/api/employee/auth/change-password"
GENERIC = "Invalid Employee ID or password"
NEW_PASSWORD = "Brand-New-Pass-9"


def actions(db):
    db.expire_all()
    return list(db.scalars(select(AuditLog.action).order_by(AuditLog.id)))


# ---------- login ----------


def test_login_success(make_client, make_employee, db):
    make_employee()
    c = make_client()
    r = employee_login(c)
    assert r.status_code == 200
    assert r.json()["employee_id"] == "EMP001"
    assert r.json()["full_name"] == "Test Employee"
    cookie = r.headers["set-cookie"].lower()
    assert "sd_employee_session=" in cookie
    assert "httponly" in cookie
    assert "samesite=lax" in cookie
    assert c.get(ME).json()["employee_id"] == "EMP001"
    assert actions(db) == ["employee_login_success"]


def test_employee_id_is_trimmed_and_case_insensitive(make_client, make_employee):
    make_employee()
    assert employee_login(make_client(), "  emp001 ").status_code == 200


@pytest.mark.parametrize(
    "employee_id,password,reason",
    [
        ("EMP001", "wrong-password", "wrong_password"),
        ("NOBODY", EMPLOYEE_PASSWORD, "unknown_employee_id"),
    ],
)
def test_failed_login_is_generic_and_audited(
    make_client, make_employee, db, employee_id, password, reason
):
    make_employee()
    r = employee_login(make_client(), employee_id, password)
    assert r.status_code == 401
    assert r.json()["detail"] == GENERIC
    assert "set-cookie" not in r.headers
    db.expire_all()
    entry = db.scalars(select(AuditLog)).one()
    assert entry.action == "employee_login_failed"
    assert entry.details == {"reason": reason}


def test_employee_without_password_cannot_log_in(make_client, make_employee, db):
    make_employee(password=None)
    r = employee_login(make_client(), password="anything-123")
    assert r.status_code == 401
    assert r.json()["detail"] == GENERIC
    db.expire_all()
    assert db.scalars(select(AuditLog)).one().details == {"reason": "no_password_set"}


def test_inactive_employee_cannot_log_in(make_client, make_employee, db):
    make_employee(is_active=False)
    r = employee_login(make_client())
    assert r.status_code == 401
    assert r.json()["detail"] == GENERIC
    db.expire_all()
    assert db.scalars(select(AuditLog)).one().details == {"reason": "inactive_account"}


def test_employee_audit_rows_have_no_admin_id(make_client, make_employee, db):
    make_employee()
    employee_login(make_client())
    db.expire_all()
    entry = db.scalars(select(AuditLog)).one()
    assert entry.admin_id is None
    assert entry.entity_type == "employee"
    assert entry.entity_id == "EMP001"


# ---------- session checks ----------


def test_me_requires_login(client):
    assert client.get(ME).status_code == 401


def test_expired_and_revoked_sessions_are_rejected(employee_client, db):
    db.query(EmployeeSession).update(
        {"expires_at": datetime.now(timezone.utc) - timedelta(minutes=1)}
    )
    db.commit()
    assert employee_client.get(ME).status_code == 401


def test_deactivated_employee_loses_access_immediately(employee_client, db):
    db.query(Employee).update({"is_active": False})
    db.commit()
    assert employee_client.get(ME).status_code == 401


def test_admin_cookie_does_not_open_employee_endpoints(make_client, make_admin):
    make_admin()
    c = make_client()
    assert admin_login(c).status_code == 200
    assert c.get(ME).status_code == 401


def test_logout(employee_client, db):
    assert employee_client.post(LOGOUT).status_code == 204
    assert employee_client.get(ME).status_code == 401
    db.expire_all()
    assert db.scalar(select(EmployeeSession.revoked_at)) is not None
    assert "employee_logout" in actions(db)


# ---------- change password ----------


def change(c, current=EMPLOYEE_PASSWORD, new=NEW_PASSWORD, **kw):
    return c.post(
        CHANGE, json={"current_password": current, "new_password": new}, **kw
    )


def test_change_password_needs_csrf_header(employee_client):
    employee_client.headers.pop("X-Requested-With")
    assert change(employee_client).status_code == 403


def test_change_password_needs_login(client):
    assert change(client).status_code == 401


def test_change_password_success(employee_client, make_client, db):
    assert change(employee_client).status_code == 204

    # Old password no longer works, new one does
    assert employee_login(make_client()).status_code == 401
    assert employee_login(make_client(), password=NEW_PASSWORD).status_code == 200

    db.expire_all()
    emp = db.scalars(select(Employee)).one()
    assert emp.password_changed_at is not None
    assert "employee_password_changed" in actions(db)


def test_change_password_signs_out_other_sessions_but_keeps_this_one(
    employee_client, make_client
):
    other = make_client()
    assert employee_login(other).status_code == 200

    assert change(employee_client).status_code == 204

    assert employee_client.get(ME).status_code == 200  # this session survives
    assert other.get(ME).status_code == 401  # the other one is gone


def test_wrong_current_password(employee_client, db):
    r = change(employee_client, current="not-my-password")
    assert r.status_code == 400
    assert r.json()["detail"] == "Current password is incorrect"
    assert "employee_password_change_failed" in actions(db)
    # password unchanged
    assert employee_login(employee_client).status_code == 200


def test_new_password_rules(employee_client):
    assert change(employee_client, new="short").status_code == 422
    assert change(employee_client, new="x" * 129).status_code == 422
    r = change(employee_client, new=EMPLOYEE_PASSWORD)
    assert r.status_code == 422
    assert "different" in r.json()["detail"]


def test_password_change_guessing_is_limited(employee_client, monkeypatch):
    monkeypatch.setattr(employee_auth, "MAX_FAILED_PASSWORD_CHANGES", 3)
    for _ in range(3):
        assert change(employee_client, current="guess-guess").status_code == 400
    assert change(employee_client, current="guess-guess").status_code == 429
    # Even the right current password is refused during the lock
    assert change(employee_client).status_code == 429


# ---------- rate limiting ----------


@pytest.fixture
def small_limits(monkeypatch):
    monkeypatch.setattr(employee_auth, "MAX_FAILED_PER_EMPLOYEE_ID", 3)
    monkeypatch.setattr(employee_auth, "MAX_FAILED_PER_IP", 5)


def test_too_many_failures_for_one_employee_id(
    make_client, make_employee, small_limits, db
):
    make_employee()
    c = make_client()
    for _ in range(3):
        assert employee_login(c, password="wrong-pass").status_code == 401
    r = employee_login(c, password="wrong-pass")
    assert r.status_code == 429
    assert int(r.headers["retry-after"]) >= 1
    assert employee_login(c).status_code == 429  # correct password, still blocked

    db.expire_all()
    entry = db.scalars(
        select(AuditLog).where(AuditLog.action == "employee_login_rate_limited")
    ).first()
    assert entry.details == {"blocked_by": ["employee_id"]}


def test_too_many_failures_from_one_ip(make_client, make_employee, small_limits):
    make_employee()
    c = make_client()
    for i in range(5):
        assert employee_login(c, f"GHOST{i}").status_code == 401
    assert employee_login(c).status_code == 429


def test_employee_failures_do_not_block_admin_login(
    make_client, make_admin, small_limits, monkeypatch
):
    import admin_auth

    monkeypatch.setattr(admin_auth, "MAX_FAILED_PER_IP", 5)
    make_admin()
    c = make_client()
    for i in range(6):
        employee_login(c, f"GHOST{i}")
    assert employee_login(c).status_code == 429
    assert admin_login(c).status_code == 200  # separate counters
