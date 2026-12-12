"""Stage 2: authentication and sessions (admin and employee)."""
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import update

import admin_auth
import employee_auth
from conftest import (
    ADMIN_PASSWORD,
    EMPLOYEE_PASSWORD,
    admin_login,
    employee_login,
)
from models import AdminSession, AdminUser, AuditLog, Employee, EmployeeSession

WRONG = "Wrong-Pass-999"


class Ctx:
    def __init__(self, kind, make_admin, make_employee, make_client):
        self.kind = kind
        self._make_client = make_client
        if kind == "admin":
            self._make = make_admin
            self.id_arg = "admin_id"
            self.module = admin_auth
            self.prefix = "/api/admin/auth"
            self.cookie = "sd_admin_session"
            self.acct_id = "ADMIN1"
            self.password = ADMIN_PASSWORD
            self.session_model = AdminSession
            self.user_model = AdminUser
            self.id_limit = admin_auth.MAX_FAILED_PER_ADMIN_ID
        else:
            self._make = make_employee
            self.id_arg = "employee_id"
            self.module = employee_auth
            self.prefix = "/api/employee/auth"
            self.cookie = "sd_employee_session"
            self.acct_id = "EMP001"
            self.password = EMPLOYEE_PASSWORD
            self.session_model = EmployeeSession
            self.user_model = Employee
            self.id_limit = employee_auth.MAX_FAILED_PER_EMPLOYEE_ID
        self.ip_limit = self.module.MAX_FAILED_PER_IP

    def client(self):
        return self._make_client()

    def make(self, ident=None, **kw):
        kw[self.id_arg] = ident or self.acct_id
        return self._make(**kw)

    def login(self, c, ident=None, password=None):
        return c.post(
            f"{self.prefix}/login",
            json={
                self.id_arg: self.acct_id if ident is None else ident,
                "password": self.password if password is None else password,
            },
        )

    def me(self, c, **kw):
        return c.get(f"{self.prefix}/me", **kw)


@pytest.fixture(params=["admin", "employee"])
def ctx(request, make_admin, make_employee, make_client):
    return Ctx(request.param, make_admin, make_employee, make_client)


# ---------- login errors ----------


def test_every_login_failure_gives_the_same_error(ctx):
    ctx.make()
    ctx.make("INACTIVE1", is_active=False)
    c = ctx.client()
    attempts = [
        ctx.login(c, "NOSUCHID1"),
        ctx.login(c, None, WRONG),
        ctx.login(c, "INACTIVE1"),
    ]
    if ctx.kind == "employee":
        ctx.make("NOPASS1", password=None)
        attempts.append(ctx.login(c, "NOPASS1", "Any-Pass-123"))
    assert [r.status_code for r in attempts] == [401] * len(attempts)
    assert len({r.json()["detail"] for r in attempts}) == 1
    assert c.cookies.get(ctx.cookie) is None


@pytest.mark.parametrize(
    "bad",
    ["empty", "no_password", "huge", "sql", "wrong_types"],
)
def test_malformed_login_payloads_never_succeed_or_crash(ctx, bad):
    ctx.make()
    c = ctx.client()
    payloads = {
        "empty": {},
        "no_password": {ctx.id_arg: ctx.acct_id},
        "huge": {ctx.id_arg: "X" * 5000, "password": "y" * 20000},
        "sql": {ctx.id_arg: "' OR '1'='1", "password": "' OR '1'='1"},
        "wrong_types": {ctx.id_arg: ["a"], "password": {"x": 1}},
    }
    r = c.post(f"{ctx.prefix}/login", json=payloads[bad])
    assert r.status_code in (401, 422)
    assert c.cookies.get(ctx.cookie) is None


def test_responses_never_contain_password_hashes(ctx):
    ctx.make()
    c = ctx.client()
    login = ctx.login(c)
    me = ctx.me(c)
    for r in (login, me):
        text = r.text.lower()
        assert "hash" not in text and "argon2" not in text


# ---------- cookie and token ----------


def test_cookie_flags(ctx):
    ctx.make()
    r = ctx.login(ctx.client())
    assert r.status_code == 200
    cookie = r.headers["set-cookie"].lower()
    assert f"{ctx.cookie}=" in cookie
    for flag in ("httponly", "samesite=lax", "max-age=28800", "path=/"):
        assert flag in cookie


def test_secure_flag_follows_the_setting(ctx, monkeypatch):
    monkeypatch.setattr(ctx.module, "COOKIE_SECURE", True)
    ctx.make()
    r = ctx.login(ctx.client())
    assert r.status_code == 200
    assert "; secure" in r.headers["set-cookie"].lower()


def test_tokens_are_random_and_stored_hashed(ctx, db):
    ctx.make()
    c1, c2 = ctx.client(), ctx.client()
    assert ctx.login(c1).status_code == 200
    assert ctx.login(c2).status_code == 200
    t1, t2 = c1.cookies.get(ctx.cookie), c2.cookies.get(ctx.cookie)
    assert t1 != t2 and len(t1) >= 32 and len(t2) >= 32
    stored = {row.token_hash for row in db.query(ctx.session_model).all()}
    assert t1 not in stored and t2 not in stored


# ---------- session lifetime and revocation ----------


def test_logout_kills_the_session_server_side(ctx):
    ctx.make()
    c = ctx.client()
    assert ctx.login(c).status_code == 200
    token = c.cookies.get(ctx.cookie)
    assert ctx.me(c).status_code == 200
    assert c.post(f"{ctx.prefix}/logout").status_code == 204
    assert ctx.me(c).status_code == 401
    # Replaying the old cookie from a fresh browser must also fail
    thief = ctx.client()
    r = ctx.me(thief, headers={"Cookie": f"{ctx.cookie}={token}"})
    assert r.status_code == 401


def test_expired_session_is_rejected(ctx, db):
    ctx.make()
    c = ctx.client()
    assert ctx.login(c).status_code == 200
    past = datetime.now(timezone.utc) - timedelta(minutes=1)
    db.execute(update(ctx.session_model).values(expires_at=past))
    db.commit()
    assert ctx.me(c).status_code == 401


def test_deactivated_account_loses_access_at_once(ctx, db):
    ctx.make()
    c = ctx.client()
    assert ctx.login(c).status_code == 200
    db.execute(update(ctx.user_model).values(is_active=False))
    db.commit()
    assert ctx.me(c).status_code == 401


# ---------- login rate limiting ----------


def _exhaust_id_limit(ctx, c):
    for _ in range(ctx.id_limit):
        assert ctx.login(c, None, WRONG).status_code == 401


def test_rate_limit_per_id_blocks_even_the_right_password(ctx):
    ctx.make()
    c = ctx.client()
    _exhaust_id_limit(ctx, c)
    r = ctx.login(c)
    assert r.status_code == 429
    assert "retry-after" in r.headers
    assert c.cookies.get(ctx.cookie) is None


def test_rate_limit_per_id_does_not_block_other_accounts(ctx):
    assert ctx.id_limit < ctx.ip_limit
    ctx.make()
    ctx.make("OTHER1")
    c = ctx.client()
    _exhaust_id_limit(ctx, c)
    assert ctx.login(c, "OTHER1").status_code == 200


def test_rate_limit_per_ip(ctx):
    ctx.make()
    c = ctx.client()
    for i in range(ctx.ip_limit):
        assert ctx.login(c, f"NOUSER{i:02d}").status_code == 401
    assert ctx.login(c).status_code == 429


def test_rate_limit_expires_after_the_window(ctx, db):
    ctx.make()
    c = ctx.client()
    _exhaust_id_limit(ctx, c)
    assert ctx.login(c).status_code == 429
    old = datetime.now(timezone.utc) - ctx.module.LOGIN_WINDOW - timedelta(minutes=1)
    db.execute(update(AuditLog).values(created_at=old))
    db.commit()
    assert ctx.login(c).status_code == 200


def test_admin_and_employee_limits_are_separate(make_admin, make_employee, make_client):
    make_admin(admin_id="SHARED1")
    make_employee(employee_id="SHARED1")
    c = make_client()
    for _ in range(admin_auth.MAX_FAILED_PER_ADMIN_ID):
        assert admin_login(c, "SHARED1", WRONG).status_code == 401
    assert admin_login(c, "SHARED1").status_code == 429
    assert employee_login(c, "SHARED1").status_code == 200


# ---------- employee password change ----------

CHANGE = "/api/employee/auth/change-password"
ME = "/api/employee/auth/me"
NEW = "New-Employee-Pass-456"


def test_change_password_needs_the_correct_current_password(employee_client):
    r = employee_client.post(
        CHANGE, json={"current_password": WRONG, "new_password": NEW}
    )
    assert r.status_code == 400


@pytest.mark.parametrize("new", ["short1", EMPLOYEE_PASSWORD, "x" * 129])
def test_change_password_rules(employee_client, new):
    r = employee_client.post(
        CHANGE, json={"current_password": EMPLOYEE_PASSWORD, "new_password": new}
    )
    assert r.status_code == 422


def test_change_password_signs_out_other_sessions(employee_client, make_client):
    other = make_client()
    assert employee_login(other).status_code == 200
    r = employee_client.post(
        CHANGE, json={"current_password": EMPLOYEE_PASSWORD, "new_password": NEW}
    )
    assert r.status_code == 204
    assert other.get(ME).status_code == 401
    assert employee_client.get(ME).status_code == 200
    fresh = make_client()
    assert employee_login(fresh, password=EMPLOYEE_PASSWORD).status_code == 401
    assert employee_login(fresh, password=NEW).status_code == 200


def test_change_password_guessing_is_locked_out(employee_client):
    for _ in range(employee_auth.MAX_FAILED_PASSWORD_CHANGES):
        r = employee_client.post(
            CHANGE, json={"current_password": WRONG, "new_password": NEW}
        )
        assert r.status_code == 400
    r = employee_client.post(
        CHANGE, json={"current_password": EMPLOYEE_PASSWORD, "new_password": NEW}
    )
    assert r.status_code == 429