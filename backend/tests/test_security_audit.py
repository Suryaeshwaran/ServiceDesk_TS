"""Stage 9: audit logging. Security-relevant actions are recorded, with no secrets."""
import json

from sqlalchemy import select

import admin_auth
from conftest import (
    ADMIN_PASSWORD,
    EMPLOYEE_PASSWORD,
    admin_login,
    employee_login,
)
from main import app
from models import AdminUser, AuditLog, Employee

A = "/api/admin"
WRONG = "Wrong-Pass-999"
FILE = {"file": ("note.txt", b"hello world", "text/plain")}


def acts(db):
    db.expire_all()
    return [a for (a,) in db.execute(select(AuditLog.action).order_by(AuditLog.id)).all()]


def rows(db, action):
    db.expire_all()
    return db.scalars(
        select(AuditLog).where(AuditLog.action == action).order_by(AuditLog.id)
    ).all()


def admin_pk(db, admin_id="ADMIN1"):
    return db.scalar(select(AdminUser.id).where(AdminUser.admin_id == admin_id))


def employee_pk(db, employee_id="EMP001"):
    return db.scalar(select(Employee.id).where(Employee.employee_id == employee_id))


def has_all(db, *expected):
    got = set(acts(db))
    missing = [a for a in expected if a not in got]
    assert missing == [], f"not audited: {missing}"


# ---------- sign-in events ----------


def test_admin_sign_in_events_are_audited(make_admin, make_client, db):
    make_admin()
    c = make_client()
    admin_login(c, "ADMIN1", WRONG)
    admin_login(c)
    c.post("/api/admin/auth/logout")
    has_all(db, "login_failed", "login_success", "logout")
    failed = rows(db, "login_failed")[0]
    assert failed.details == {"reason": "wrong_password"}
    assert failed.ip_address is not None
    assert failed.entity_id == "ADMIN1"
    assert rows(db, "login_success")[0].admin_id == admin_pk(db)


def test_employee_sign_in_events_are_audited(make_employee, make_client, db):
    make_employee()
    c = make_client()
    employee_login(c, "EMP001", WRONG)
    employee_login(c)
    c.post("/api/employee/auth/logout")
    has_all(db, "employee_login_failed", "employee_login_success", "employee_logout")
    for action in ("employee_login_failed", "employee_login_success", "employee_logout"):
        row = rows(db, action)[0]
        assert row.admin_id is None and row.entity_id == "EMP001"


def test_rate_limited_logins_are_audited(make_admin, make_client, db):
    make_admin()
    c = make_client()
    for _ in range(admin_auth.MAX_FAILED_PER_ADMIN_ID):
        admin_login(c, "ADMIN1", WRONG)
    assert admin_login(c).status_code == 429
    has_all(db, "login_rate_limited")


def test_access_denied_is_audited(make_admin, make_client, db):
    make_admin(admin_id="VIEW1", role="Viewer")
    c = make_client()
    assert admin_login(c, "VIEW1").status_code == 200
    assert c.get("/api/admin/tickets").status_code == 403
    row = rows(db, "access_denied")[0]
    assert row.admin_id == admin_pk(db, "VIEW1")
    assert row.details["path"] == "/api/admin/tickets"


# ---------- admin actions ----------


def test_ticket_changes_are_audited_with_the_actor(admin_client, make_employee, make_ticket, db):
    t = make_ticket(make_employee())
    n = t.ticket_number
    me = admin_pk(db)
    assert admin_client.patch(f"{A}/tickets/{n}/assignment", json={"assigned_admin_id": me}).status_code == 200
    assert admin_client.patch(f"{A}/tickets/{n}/priority", json={"priority": "High"}).status_code == 200
    assert admin_client.patch(f"{A}/tickets/{n}/status", json={"status": "In Progress"}).status_code == 200
    for action in ("ticket_assigned", "ticket_priority_changed", "ticket_status_changed"):
        row = rows(db, action)[0]
        assert row.admin_id == me and row.entity_id == n


def test_attachment_events_are_audited(employee_client, admin_client, make_ticket, db):
    emp = db.query(Employee).filter_by(employee_id="EMP001").one()
    n = make_ticket(emp).ticket_number
    r1 = employee_client.post(f"/api/employee/tickets/{n}/attachments", files=FILE)
    r2 = admin_client.post(f"{A}/tickets/{n}/attachments", files=FILE)
    assert r1.status_code == 201 and r2.status_code == 201
    assert employee_client.delete(f"/api/employee/tickets/{n}/attachments/{r1.json()['id']}").status_code == 204
    assert admin_client.delete(f"{A}/tickets/{n}/attachments/{r2.json()['id']}").status_code == 204
    me = admin_pk(db)
    for action in ("attachment_uploaded", "attachment_deleted"):
        found = rows(db, action)
        assert len(found) == 2
        assert {r.admin_id for r in found} == {None, me}


def test_employee_account_actions_are_audited(admin_client, make_category, db):
    me = admin_pk(db)
    r = admin_client.post(f"{A}/employees", json={
        "employee_id": "EMP002", "full_name": "Second", "password": EMPLOYEE_PASSWORD})
    assert r.status_code == 201
    pk = r.json()["id"]
    assert admin_client.patch(f"{A}/employees/{pk}", json={"full_name": "Renamed"}).status_code == 200
    assert admin_client.post(f"{A}/employees/{pk}/reset-password",
                             json={"new_password": "Reset-Pass-789"}).status_code == 204
    assert admin_client.post(f"{A}/employees/{pk}/deactivate").status_code == 200
    assert admin_client.post(f"{A}/employees/{pk}/activate").status_code == 200
    csv = b"EMP003,Third Person,Valid-Pass-303"
    assert admin_client.post(f"{A}/employees/import", files={"file": ("e.csv", csv, "text/csv")}).status_code == 200
    has_all(db, "employee_created", "employee_name_corrected", "employee_password_reset",
            "employee_deactivated", "employee_activated", "employee_imported")
    for action in ("employee_created", "employee_name_corrected", "employee_password_reset",
                   "employee_deactivated", "employee_activated", "employee_imported"):
        assert rows(db, action)[0].admin_id == me


def test_employee_password_change_is_audited(employee_client, db):
    url = "/api/employee/auth/change-password"
    new = "New-Employee-Pass-456"
    assert employee_client.post(url, json={"current_password": WRONG, "new_password": new}).status_code == 400
    assert employee_client.post(url, json={"current_password": EMPLOYEE_PASSWORD, "new_password": new}).status_code == 204
    has_all(db, "employee_password_change_failed", "employee_password_changed")
    for action in ("employee_password_change_failed", "employee_password_changed"):
        row = rows(db, action)[0]
        assert row.admin_id is None and row.entity_id == "EMP001"


def test_category_changes_are_audited(admin_client, make_category, db):
    make_category(name="Hardware")
    r = admin_client.post(f"{A}/categories", json={"name": "Network"})
    assert r.status_code == 201
    cid = r.json()["id"]
    assert admin_client.patch(f"{A}/categories/{cid}", json={"description": "LAN"}).status_code == 200
    assert admin_client.post(f"{A}/categories/{cid}/deactivate").status_code == 200
    assert admin_client.post(f"{A}/categories/{cid}/reactivate").status_code == 200
    has_all(db, "category_created", "category_updated",
            "category_deactivated", "category_reactivated")


def test_admin_account_changes_are_audited(admin_client, make_admin, db):
    make_admin(admin_id="ADMIN2")
    pk2 = admin_pk(db, "ADMIN2")
    new = "New-Admin-Pass-456"
    r = admin_client.post(f"{A}/admins", json={
        "admin_id": "NEWADM", "full_name": "New Admin", "password": ADMIN_PASSWORD})
    assert r.status_code == 201
    assert admin_client.patch(f"{A}/admins/{pk2}", json={"full_name": "Renamed"}).status_code == 200
    assert admin_client.post(f"{A}/admins/{pk2}/deactivate").status_code == 200
    assert admin_client.post(f"{A}/admins/{pk2}/reactivate").status_code == 200
    assert admin_client.post(f"{A}/admins/{pk2}/reset-password",
                             json={"new_password": "Reset-Pass-789"}).status_code == 204
    assert admin_client.post(f"{A}/admins/me/password",
                             json={"current_password": WRONG, "new_password": new}).status_code == 400
    assert admin_client.post(f"{A}/admins/me/password",
                             json={"current_password": ADMIN_PASSWORD, "new_password": new}).status_code == 204
    names = ("admin_created", "admin_updated", "admin_deactivated", "admin_reactivated",
             "admin_password_reset", "admin_password_change_failed", "admin_password_changed")
    has_all(db, *names)
    me = admin_pk(db)
    for action in names:
        assert rows(db, action)[0].admin_id == me


# ---------- no secrets, no edits ----------

SECRETS = [
    "Leak-Check-Wrong-1", "Leak-Check-Admin-2", "Leak-Check-Emp-3",
    "Leak-Check-Reset-4", "Leak-Check-New-5", "Leak-Check-Imp-6",
]


def test_audit_never_contains_passwords_or_tokens(admin_client, employee_client, make_client, db):
    admin_login(make_client(), "ADMIN1", SECRETS[0])
    employee_login(make_client(), "EMP001", SECRETS[0])
    r = admin_client.post(f"{A}/admins", json={
        "admin_id": "NEWADM", "full_name": "New Admin", "password": SECRETS[1]})
    assert r.status_code == 201
    r = admin_client.post(f"{A}/employees", json={
        "employee_id": "EMP002", "full_name": "Second", "password": SECRETS[2]})
    assert r.status_code == 201
    pk2 = r.json()["id"]
    assert admin_client.post(f"{A}/employees/{pk2}/reset-password",
                             json={"new_password": SECRETS[3]}).status_code == 204
    assert employee_client.post("/api/employee/auth/change-password", json={
        "current_password": EMPLOYEE_PASSWORD, "new_password": SECRETS[4]}).status_code == 204
    assert admin_client.post(f"{A}/admins/me/password", json={
        "current_password": SECRETS[0], "new_password": SECRETS[4]}).status_code == 400
    csv = f"EMP003,Third Person,{SECRETS[5]}".encode()
    assert admin_client.post(f"{A}/employees/import",
                             files={"file": ("e.csv", csv, "text/csv")}).status_code == 200

    tokens = [admin_client.cookies.get("sd_admin_session"),
              employee_client.cookies.get("sd_employee_session")]
    forbidden = SECRETS + [ADMIN_PASSWORD, EMPLOYEE_PASSWORD] + [t for t in tokens if t]
    db.expire_all()
    blob = "\n".join(
        f"{r.action}|{r.entity_type}|{r.entity_id}|"
        f"{json.dumps(r.details, default=str)}|{r.user_agent}|{r.ip_address}"
        for r in db.scalars(select(AuditLog)).all()
    )
    leaked = [s for s in forbidden if s in blob]
    assert leaked == []


def test_audit_endpoints_are_read_only():
    paths = {p: item for p, item in app.openapi()["paths"].items() if "/audit" in p}
    assert paths, "no audit routes found"
    for path, item in paths.items():
        assert set(item) <= {"get"}, f"{path} allows {sorted(item)}"
