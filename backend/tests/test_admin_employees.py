import pytest
from sqlalchemy import select

from conftest import (
    CSRF_HEADERS,
    EMPLOYEE_PASSWORD,
    admin_login,
    employee_login,
)
from models import AuditLog, Employee, EmployeeSession, Ticket, TicketCategory

BASE = "/api/admin/employees"
GOOD = {"employee_id": "NEW001", "full_name": "New Person", "password": "Passw0rd-1"}


def last_audit(db, action):
    db.expire_all()
    return db.scalars(
        select(AuditLog).where(AuditLog.action == action).order_by(AuditLog.id.desc())
    ).first()


def create(c, **over):
    return c.post(BASE, json={**GOOD, **over})


# ---------- access ----------


def test_endpoints_need_admin_login(client, make_employee):
    make_employee()
    assert client.get(BASE).status_code == 401
    assert client.post(BASE, json=GOOD).status_code == 401
    assert client.patch(f"{BASE}/1", json={"full_name": "X"}).status_code == 401
    assert client.post(f"{BASE}/1/deactivate").status_code == 401


def test_non_administrator_gets_403_everywhere(client, make_admin, make_employee):
    make_admin(admin_id="TECH1", role="Technician")
    emp = make_employee()
    admin_login(client, "TECH1")
    assert client.get(BASE).status_code == 403
    assert create(client).status_code == 403
    assert client.patch(f"{BASE}/{emp.id}", json={"full_name": "X"}).status_code == 403
    assert client.post(f"{BASE}/{emp.id}/deactivate").status_code == 403
    assert (
        client.post(f"{BASE}/{emp.id}/reset-password", json={"new_password": "Passw0rd-1"}).status_code
        == 403
    )
    assert client.post(f"{BASE}/import", files={"file": ("a.csv", b"x")}).status_code == 403


# ---------- create ----------


def test_create_employee(admin_client, db):
    r = create(admin_client, employee_id=" new001 ", full_name="  New   Person ")
    assert r.status_code == 201
    body = r.json()
    assert body["employee_id"] == "NEW001"  # trimmed and upper-cased
    assert body["full_name"] == "New Person"  # spaces collapsed
    assert body["is_active"] is True
    assert body["has_password"] is True
    assert body["ticket_count"] == 0
    assert "Passw0rd-1" not in r.text
    assert "password_hash" not in body

    db.expire_all()
    emp = db.scalars(select(Employee)).one()
    assert emp.password_hash.startswith("$argon2id$")
    assert "Passw0rd-1" not in emp.password_hash

    entry = last_audit(db, "employee_created")
    assert entry.entity_id == "NEW001"
    assert entry.admin_id is not None
    assert "Passw0rd-1" not in str(entry.details)


def test_new_employee_can_sign_in(admin_client, make_client):
    create(admin_client)
    assert employee_login(make_client(), "NEW001", "Passw0rd-1").status_code == 200


def test_duplicate_employee_id_is_rejected(admin_client):
    assert create(admin_client).status_code == 201
    r = create(admin_client, employee_id="new001")
    assert r.status_code == 409
    assert "already exists" in r.json()["detail"]


@pytest.mark.parametrize(
    "over",
    [
        {"employee_id": "ab"},  # too short
        {"employee_id": "has space"},
        {"employee_id": "bad/char"},
        {"employee_id": "A" * 51},
        {"full_name": "   "},
        {"full_name": "N" * 151},
        {"password": "short"},
        {"password": "p" * 129},
    ],
)
def test_create_validation(admin_client, db, over):
    assert create(admin_client, **over).status_code == 422
    assert db.scalar(select(Employee.id)) is None


# ---------- list ----------


def test_list_and_search(admin_client, make_employee):
    make_employee("EMP002", full_name="Bravo Singh")
    make_employee("EMP001", full_name="Alpha Kumar")
    items = admin_client.get(BASE).json()
    assert [i["employee_id"] for i in items] == ["EMP001", "EMP002"]  # sorted
    assert all("password_hash" not in i for i in items)

    assert [i["employee_id"] for i in admin_client.get(BASE, params={"q": "bravo"}).json()] == ["EMP002"]
    assert [i["employee_id"] for i in admin_client.get(BASE, params={"q": "emp00"}).json()] == ["EMP001", "EMP002"]
    assert admin_client.get(BASE, params={"q": "zzz"}).json() == []


def test_list_shows_password_flag_and_ticket_count(admin_client, make_employee, db):
    emp = make_employee("EMP001")
    make_employee("EMP002", password=None)
    cat = TicketCategory(name="Hardware")
    db.add(cat)
    db.commit()
    for n in ("T-1", "T-2"):
        db.add(Ticket(ticket_number=n, employee_id=emp.id, category_id=cat.id,
                      subject="s", description="d"))
    db.commit()

    by_id = {i["employee_id"]: i for i in admin_client.get(BASE).json()}
    assert by_id["EMP001"]["ticket_count"] == 2
    assert by_id["EMP001"]["has_password"] is True
    assert by_id["EMP002"]["ticket_count"] == 0
    assert by_id["EMP002"]["has_password"] is False


# ---------- rename ----------


def test_rename_employee(admin_client, make_employee, db):
    emp = make_employee(full_name="Old Name")
    r = admin_client.patch(f"{BASE}/{emp.id}", json={"full_name": "  New   Name "})
    assert r.status_code == 200
    assert r.json()["full_name"] == "New Name"
    entry = last_audit(db, "employee_name_corrected")
    assert entry.details == {"old_name": "Old Name", "new_name": "New Name"}


def test_rename_to_same_name_writes_no_audit(admin_client, make_employee, db):
    emp = make_employee(full_name="Same Name")
    assert admin_client.patch(f"{BASE}/{emp.id}", json={"full_name": "Same  Name"}).status_code == 200
    assert last_audit(db, "employee_name_corrected") is None


def test_rename_validation_and_unknown_employee(admin_client, make_employee):
    emp = make_employee()
    assert admin_client.patch(f"{BASE}/{emp.id}", json={"full_name": " "}).status_code == 422
    assert admin_client.patch(f"{BASE}/9999", json={"full_name": "X"}).status_code == 404


# ---------- reset password ----------


def test_reset_password_revokes_sessions(admin_client, make_client, make_employee, db):
    emp = make_employee()
    employee = make_client()
    assert employee_login(employee).status_code == 200

    r = admin_client.post(f"{BASE}/{emp.id}/reset-password", json={"new_password": "Reset-Pass-77"})
    assert r.status_code == 204

    assert employee.get("/api/employee/auth/me").status_code == 401  # signed out
    assert employee_login(make_client()).status_code == 401  # old password
    assert employee_login(make_client(), password="Reset-Pass-77").status_code == 200

    entry = last_audit(db, "employee_password_reset")
    assert entry.details == {"sessions_revoked": 1}
    assert "Reset-Pass-77" not in str(entry.details)


def test_reset_password_gives_login_to_employee_without_password(
    admin_client, make_client, make_employee
):
    emp = make_employee(password=None)
    admin_client.post(f"{BASE}/{emp.id}/reset-password", json={"new_password": "Reset-Pass-77"})
    assert employee_login(make_client(), password="Reset-Pass-77").status_code == 200


def test_reset_password_validation(admin_client, make_employee):
    emp = make_employee()
    assert admin_client.post(f"{BASE}/{emp.id}/reset-password", json={"new_password": "short"}).status_code == 422
    assert admin_client.post(f"{BASE}/9999/reset-password", json={"new_password": "Reset-Pass-77"}).status_code == 404


# ---------- deactivate / activate ----------


def test_deactivate_blocks_login_and_revokes_sessions(
    admin_client, make_client, make_employee, db
):
    emp = make_employee()
    employee = make_client()
    employee_login(employee)

    r = admin_client.post(f"{BASE}/{emp.id}/deactivate")
    assert r.status_code == 200
    assert r.json()["is_active"] is False

    assert employee.get("/api/employee/auth/me").status_code == 401
    assert employee_login(make_client()).status_code == 401
    assert last_audit(db, "employee_deactivated").details == {"sessions_revoked": 1}


def test_deactivate_keeps_tickets(admin_client, make_employee, db):
    emp = make_employee()
    cat = TicketCategory(name="Hardware")
    db.add(cat)
    db.commit()
    db.add(Ticket(ticket_number="T-1", employee_id=emp.id, category_id=cat.id,
                  subject="s", description="d"))
    db.commit()
    r = admin_client.post(f"{BASE}/{emp.id}/deactivate")
    assert r.json()["ticket_count"] == 1
    db.expire_all()
    assert db.scalar(select(Ticket.id)) is not None


def test_deactivate_twice_is_harmless(admin_client, make_employee, db):
    emp = make_employee()
    admin_client.post(f"{BASE}/{emp.id}/deactivate")
    assert admin_client.post(f"{BASE}/{emp.id}/deactivate").status_code == 200
    db.expire_all()
    n = db.scalars(select(AuditLog).where(AuditLog.action == "employee_deactivated")).all()
    assert len(n) == 1


def test_activate_restores_login(admin_client, make_client, make_employee, db):
    emp = make_employee(is_active=False)
    r = admin_client.post(f"{BASE}/{emp.id}/activate")
    assert r.status_code == 200
    assert r.json()["is_active"] is True
    assert employee_login(make_client()).status_code == 200
    assert last_audit(db, "employee_activated") is not None


def test_activate_deactivate_unknown_employee(admin_client):
    assert admin_client.post(f"{BASE}/9999/activate").status_code == 404
    assert admin_client.post(f"{BASE}/9999/deactivate").status_code == 404


# ---------- CSV import ----------


def upload(c, content, dry_run=False):
    data = content.encode("utf-8") if isinstance(content, str) else content
    return c.post(
        f"{BASE}/import",
        params={"dry_run": str(dry_run).lower()},
        files={"file": ("employees.csv", data, "text/csv")},
    )


def count_employees(db):
    db.expire_all()
    return len(db.scalars(select(Employee)).all())


def test_import_with_header(admin_client, make_client, db):
    csv_text = "employee_id,full_name,password\nimp001,Alice One,Passw0rd-1\nIMP002,Bob Two,Passw0rd-2\n"
    r = upload(admin_client, csv_text)
    assert r.status_code == 200
    assert r.json() == {"dry_run": False, "saved": True, "total_rows": 2, "valid_rows": 2, "errors": []}
    assert count_employees(db) == 2
    assert employee_login(make_client(), "IMP001", "Passw0rd-1").status_code == 200

    entry = last_audit(db, "employee_imported")
    assert entry.details == {"count": 2, "source": "csv"}
    assert "Passw0rd" not in str(entry.details)


def test_import_without_header_with_bom_and_blank_lines(admin_client, db):
    csv_text = "﻿IMP001,Alice One,Passw0rd-1\n\n   \nIMP002,Bob Two,Passw0rd-2\n"
    r = upload(admin_client, csv_text)
    assert r.json()["saved"] is True
    assert r.json()["total_rows"] == 2
    assert count_employees(db) == 2


def test_import_dry_run_saves_nothing(admin_client, db):
    r = upload(admin_client, "IMP001,Alice,Passw0rd-1\n", dry_run=True)
    assert r.status_code == 200
    assert r.json()["dry_run"] is True
    assert r.json()["saved"] is False
    assert r.json()["valid_rows"] == 1
    assert count_employees(db) == 0


def test_import_is_all_or_nothing(admin_client, make_employee, db):
    make_employee("EXIST01")
    csv_text = (
        "employee_id,full_name,password\n"
        "IMP001,Good Row,Passw0rd-1\n"      # row 2, fine
        "ab,Bad Id,Passw0rd-2\n"            # row 3, bad id
        "IMP003,,Passw0rd-3\n"              # row 4, no name
        "IMP004,Short Pw,short\n"           # row 5, short password
        "IMP001,Repeat,Passw0rd-6\n"        # row 6, repeated in file
        "exist01,Already There,Passw0rd-7\n"  # row 7, exists in database
        "IMP008,Too,Many,Columns\n"         # row 8, wrong column count
    )
    r = upload(admin_client, csv_text)
    assert r.status_code == 200
    body = r.json()
    assert body["saved"] is False
    assert body["total_rows"] == 7
    assert body["valid_rows"] == 1
    rows_with_errors = {e["row"] for e in body["errors"]}
    assert rows_with_errors == {3, 4, 5, 6, 7, 8}
    assert count_employees(db) == 1  # only the one that existed before


def test_import_errors_never_echo_passwords(admin_client):
    r = upload(admin_client, "ab,Name,Secret-Pass-1\nIMP001,Name,tiny\n")
    assert "Secret-Pass-1" not in r.text
    assert "tiny" not in r.text


def test_import_rejects_bad_files(admin_client, db):
    assert upload(admin_client, "").status_code == 422
    assert upload(admin_client, "employee_id,full_name,password\n").status_code == 422
    assert upload(admin_client, b"\xff\xfe\x00bad bytes").status_code == 422
    assert upload(admin_client, b"a" * (1024 * 1024 + 1)).status_code == 413
    assert count_employees(db) == 0


def test_import_row_limit(admin_client, db):
    rows = "".join(f"IMP{i:04d},Person {i},Passw0rd-1\n" for i in range(1001))
    r = upload(admin_client, rows, dry_run=True)
    assert r.status_code == 422
    assert "1000" in r.json()["detail"]
    ok = "".join(f"IMP{i:04d},Person {i},Passw0rd-1\n" for i in range(1000))
    assert upload(admin_client, ok, dry_run=True).json()["valid_rows"] == 1000


def test_import_needs_csrf_header(admin_client):
    admin_client.headers.pop("X-Requested-With")
    assert upload(admin_client, "IMP001,Alice,Passw0rd-1\n").status_code == 403
