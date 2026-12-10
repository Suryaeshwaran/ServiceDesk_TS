import io
import os
import zipfile
from pathlib import Path

import pytest
from sqlalchemy import select

import attachment_service
from conftest import admin_login
from models import AdminUser, AuditLog, Employee, TicketAttachment

EMP = "/api/employee/tickets"
ADM = "/api/admin/tickets"

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 20
JPG = b"\xff\xd8\xff\xe0" + b"0" * 20
PDF = b"%PDF-1.4\n" + b"0" * 20


def ooxml(part: str) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr(part, "<x/>")
    return buf.getvalue()


DOCX = ooxml("word/document.xml")
XLSX = ooxml("xl/workbook.xml")


def upload(client, base, number, name, data, content_type="application/octet-stream"):
    return client.post(
        f"{base}/{number}/attachments", files={"file": (name, data, content_type)}
    )


def on_disk(storage_path: str) -> Path:
    return attachment_service.BASE_DIR / storage_path


def count_rows(db):
    db.expire_all()
    return len(db.scalars(select(TicketAttachment)).all())


@pytest.fixture
def my_ticket(employee_client, make_ticket, db):
    emp = db.scalar(select(Employee).where(Employee.employee_id == "EMP001"))
    return make_ticket(emp)


@pytest.fixture
def admin(make_client, make_admin):
    make_admin()
    c = make_client()
    assert admin_login(c).status_code == 200
    return c


# ---------- storage folder safety ----------


def test_tests_use_a_temporary_attachment_folder():
    assert "sd_test_attachments_" in str(attachment_service.BASE_DIR)


# ---------- employee upload ----------


def test_employee_upload_and_download(employee_client, my_ticket, db):
    n = my_ticket.ticket_number
    r = upload(employee_client, EMP, n, "notes.txt", b"hello world", "application/x-evil")
    assert r.status_code == 201
    body = r.json()
    assert body["original_filename"] == "notes.txt"
    assert body["content_type"] == "text/plain"  # decided by the server, not the client
    assert body["file_size_bytes"] == 11
    assert body["uploader_type"] == "Employee"
    assert "storage_path" not in body

    db.expire_all()
    row = db.scalars(select(TicketAttachment)).one()
    assert on_disk(row.storage_path).read_bytes() == b"hello world"
    assert row.storage_path != "notes.txt" and row.storage_path.endswith(".txt")
    assert row.employee_id is not None and row.admin_id is None

    audit = db.scalars(select(AuditLog).where(AuditLog.action == "attachment_uploaded")).one()
    assert audit.entity_id == n
    assert audit.details["filename"] == "notes.txt"
    assert audit.details["employee_id"] == "EMP001"

    listed = employee_client.get(f"{EMP}/{n}/attachments").json()
    assert [a["original_filename"] for a in listed] == ["notes.txt"]

    d = employee_client.get(f"{EMP}/{n}/attachments/{body['id']}/download")
    assert d.status_code == 200
    assert d.content == b"hello world"
    assert "attachment" in d.headers["content-disposition"]
    assert "notes.txt" in d.headers["content-disposition"]
    assert d.headers["x-content-type-options"] == "nosniff"
    assert d.headers["content-type"].startswith("text/plain")


@pytest.mark.parametrize(
    "name,data,content_type",
    [
        ("a.png", PNG, "image/png"),
        ("a.jpg", JPG, "image/jpeg"),
        ("a.jpeg", JPG, "image/jpeg"),
        ("a.pdf", PDF, "application/pdf"),
        ("a.txt", b"text", "text/plain"),
        ("a.log", b"log line", "text/plain"),
        ("a.csv", b"a,b\n1,2\n", "text/csv"),
        ("a.docx", DOCX, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
        ("a.xlsx", XLSX, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
        ("UPPER.PNG", PNG, "image/png"),
    ],
)
def test_allowed_file_types(employee_client, my_ticket, name, data, content_type):
    r = upload(employee_client, EMP, my_ticket.ticket_number, name, data)
    assert r.status_code == 201
    assert r.json()["content_type"] == content_type


@pytest.mark.parametrize(
    "name,data,status",
    [
        ("virus.exe", b"MZ" + b"0" * 20, 415),
        ("page.html", b"<script>alert(1)</script>", 415),
        ("noextension", b"hello", 415),
        ("fake.png", b"this is not a png", 415),
        ("fake.pdf", b"not a pdf", 415),
        ("fake.docx", b"PK\x03\x04 not really", 415),
        ("wrong.xlsx", DOCX, 415),  # a Word file named .xlsx
        ("binary.txt", b"abc\x00def", 415),
        ("latin.txt", b"caf\xe9", 415),
        ("empty.txt", b"", 400),
    ],
)
def test_rejected_files_are_not_saved(employee_client, my_ticket, db, name, data, status):
    r = upload(employee_client, EMP, my_ticket.ticket_number, name, data)
    assert r.status_code == status
    assert count_rows(db) == 0
    assert not any(attachment_service.BASE_DIR.rglob("*.*"))  # nothing left on disk


def test_file_over_10mb_is_rejected(employee_client, my_ticket, db):
    big = b"a" * (attachment_service.MAX_FILE_SIZE_BYTES + 1)
    r = upload(employee_client, EMP, my_ticket.ticket_number, "big.txt", big)
    assert r.status_code == 413
    assert count_rows(db) == 0


def test_file_name_is_cleaned_and_cannot_escape_the_folder(employee_client, my_ticket, db):
    r = upload(employee_client, EMP, my_ticket.ticket_number, "../../evil.txt", b"x")
    assert r.status_code == 201
    assert r.json()["original_filename"] == "evil.txt"
    db.expire_all()
    row = db.scalars(select(TicketAttachment)).one()
    path = on_disk(row.storage_path).resolve()
    assert path.is_relative_to(attachment_service.BASE_DIR)
    assert path.parent.name == str(my_ticket.id)

    r = upload(employee_client, EMP, my_ticket.ticket_number, "C:\\temp\\win.txt", b"x")
    assert r.json()["original_filename"] == "win.txt"


def test_long_file_names_are_shortened(employee_client, my_ticket):
    r = upload(employee_client, EMP, my_ticket.ticket_number, "n" * 300 + ".txt", b"x")
    assert r.status_code == 201
    assert len(r.json()["original_filename"]) == 255
    assert r.json()["original_filename"].endswith(".txt")


def test_employee_limit_is_five_files_and_admin_files_do_not_count(
    employee_client, admin, my_ticket
):
    n = my_ticket.ticket_number
    for i in range(attachment_service.MAX_ATTACHMENTS_PER_TICKET):
        assert upload(employee_client, EMP, n, f"f{i}.txt", b"x").status_code == 201
    r = upload(employee_client, EMP, n, "one-more.txt", b"x")
    assert r.status_code == 409
    assert "at most 5" in r.json()["detail"]

    # IT can still add files, and they do not use up the employee's allowance
    assert upload(admin, ADM, n, "from-it.txt", b"x").status_code == 201
    assert upload(employee_client, EMP, n, "still-blocked.txt", b"x").status_code == 409


def test_deleting_a_file_frees_a_slot(employee_client, my_ticket):
    n = my_ticket.ticket_number
    ids = [
        upload(employee_client, EMP, n, f"f{i}.txt", b"x").json()["id"]
        for i in range(5)
    ]
    assert employee_client.delete(f"{EMP}/{n}/attachments/{ids[0]}").status_code == 204
    assert upload(employee_client, EMP, n, "new.txt", b"x").status_code == 201


def test_employee_attachment_access_rules(client, employee_client, my_ticket):
    n = my_ticket.ticket_number
    assert client.get(f"{EMP}/{n}/attachments").status_code == 401
    assert upload(client, EMP, n, "a.txt", b"x").status_code == 401
    employee_client.headers.pop("X-Requested-With")
    assert upload(employee_client, EMP, n, "a.txt", b"x").status_code == 403


def test_employee_cannot_reach_other_employees_attachments(
    employee_client, make_client, make_employee, make_ticket, admin, db
):
    other = make_employee("EMP002")
    t = make_ticket(other)
    # IT adds a file to the other employee's ticket
    att = upload(admin, ADM, t.ticket_number, "private.txt", b"secret").json()

    base = f"{EMP}/{t.ticket_number}/attachments"
    assert employee_client.get(base).status_code == 404
    assert upload(employee_client, EMP, t.ticket_number, "a.txt", b"x").status_code == 404
    assert employee_client.get(f"{base}/{att['id']}/download").status_code == 404
    assert employee_client.delete(f"{base}/{att['id']}").status_code == 404
    assert count_rows(db) == 1


def test_attachment_id_from_another_ticket_is_404(employee_client, my_ticket, make_ticket, db):
    emp = db.scalar(select(Employee).where(Employee.employee_id == "EMP001"))
    second = make_ticket(emp)
    att = upload(employee_client, EMP, my_ticket.ticket_number, "a.txt", b"x").json()
    url = f"{EMP}/{second.ticket_number}/attachments/{att['id']}"
    assert employee_client.get(f"{url}/download").status_code == 404
    assert employee_client.delete(url).status_code == 404


# ---------- employee delete ----------


def test_employee_deletes_own_file(employee_client, my_ticket, db):
    n = my_ticket.ticket_number
    att = upload(employee_client, EMP, n, "a.txt", b"bye").json()
    db.expire_all()
    path = on_disk(db.scalars(select(TicketAttachment)).one().storage_path)
    assert path.exists()

    assert employee_client.delete(f"{EMP}/{n}/attachments/{att['id']}").status_code == 204
    assert not path.exists()
    assert count_rows(db) == 0
    audit = db.scalars(select(AuditLog).where(AuditLog.action == "attachment_deleted")).one()
    assert audit.details["filename"] == "a.txt"
    assert audit.details["employee_id"] == "EMP001"
    assert employee_client.delete(f"{EMP}/{n}/attachments/{att['id']}").status_code == 404


def test_employee_cannot_delete_it_files(employee_client, admin, my_ticket, db):
    n = my_ticket.ticket_number
    att = upload(admin, ADM, n, "from-it.txt", b"x").json()
    r = employee_client.delete(f"{EMP}/{n}/attachments/{att['id']}")
    assert r.status_code == 403
    assert count_rows(db) == 1


def test_no_delete_on_closed_ticket(employee_client, my_ticket, db):
    n = my_ticket.ticket_number
    att = upload(employee_client, EMP, n, "a.txt", b"x").json()
    my_ticket.status = "Closed"
    db.merge(my_ticket)
    db.commit()
    r = employee_client.delete(f"{EMP}/{n}/attachments/{att['id']}")
    assert r.status_code == 409
    assert count_rows(db) == 1


def test_delete_needs_csrf_header(employee_client, my_ticket):
    n = my_ticket.ticket_number
    att = upload(employee_client, EMP, n, "a.txt", b"x").json()
    employee_client.headers.pop("X-Requested-With")
    assert employee_client.delete(f"{EMP}/{n}/attachments/{att['id']}").status_code == 403


# ---------- download edge cases ----------


def test_missing_file_on_disk_gives_404(employee_client, my_ticket, db):
    n = my_ticket.ticket_number
    att = upload(employee_client, EMP, n, "a.txt", b"x").json()
    db.expire_all()
    on_disk(db.scalars(select(TicketAttachment)).one().storage_path).unlink()
    r = employee_client.get(f"{EMP}/{n}/attachments/{att['id']}/download")
    assert r.status_code == 404
    assert "missing" in r.json()["detail"]


def test_stored_path_outside_storage_folder_is_never_served(
    employee_client, admin, my_ticket, db, tmp_path
):
    outside = tmp_path / "outside.txt"
    outside.write_text("do not serve")
    row = TicketAttachment(
        ticket_id=my_ticket.id,
        original_filename="x.txt",
        storage_path=os.path.relpath(outside, attachment_service.BASE_DIR),
        content_type="text/plain",
        file_size_bytes=12,
        uploader_type="Admin",
        admin_id=db.scalar(select(AdminUser.id)),
    )
    db.add(row)
    db.commit()

    n = my_ticket.ticket_number
    assert employee_client.get(f"{EMP}/{n}/attachments/{row.id}/download").status_code == 404
    assert admin.get(f"{ADM}/{n}/attachments/{row.id}/download").status_code == 404


# ---------- admin side ----------


def test_admin_upload_list_download(admin, employee_client, my_ticket, db):
    n = my_ticket.ticket_number
    upload(employee_client, EMP, n, "from-employee.txt", b"emp")
    r = upload(admin, ADM, n.lower(), "from-it.pdf", PDF)
    assert r.status_code == 201
    body = r.json()
    assert body["uploader_type"] == "Admin"
    assert body["uploader_name"] == "Test Admin"
    assert body["content_type"] == "application/pdf"
    assert "storage_path" not in body

    db.expire_all()
    row = db.scalars(select(TicketAttachment).where(TicketAttachment.id == body["id"])).one()
    assert row.admin_id is not None and row.employee_id is None
    audit = db.scalars(select(AuditLog).where(AuditLog.action == "attachment_uploaded")).all()
    assert any(a.admin_id is not None and a.details["filename"] == "from-it.pdf" for a in audit)

    listed = admin.get(f"{ADM}/{n}/attachments").json()
    assert [(a["uploader_type"], a["uploader_name"], a["original_filename"]) for a in listed] == [
        ("Employee", "Test Employee", "from-employee.txt"),
        ("Admin", "Test Admin", "from-it.pdf"),
    ]

    d = admin.get(f"{ADM}/{n}/attachments/{body['id']}/download")
    assert d.status_code == 200 and d.content == PDF
    assert "attachment" in d.headers["content-disposition"]
    assert d.headers["x-content-type-options"] == "nosniff"


def test_employee_sees_it_files_in_their_list(admin, employee_client, my_ticket):
    n = my_ticket.ticket_number
    upload(admin, ADM, n, "from-it.txt", b"x")
    listed = employee_client.get(f"{EMP}/{n}/attachments").json()
    assert [(a["original_filename"], a["uploader_type"]) for a in listed] == [
        ("from-it.txt", "Admin")
    ]
    assert set(listed[0]) == {
        "id", "original_filename", "content_type", "file_size_bytes",
        "uploader_type", "uploaded_at",
    }


def test_admin_upload_validation(admin, my_ticket, db):
    n = my_ticket.ticket_number
    assert upload(admin, ADM, n, "virus.exe", b"MZ00").status_code == 415
    assert upload(admin, ADM, n, "fake.png", b"nope").status_code == 415
    assert upload(admin, ADM, n, "empty.txt", b"").status_code == 400
    big = b"a" * (attachment_service.MAX_FILE_SIZE_BYTES + 1)
    assert upload(admin, ADM, n, "big.txt", big).status_code == 413
    assert upload(admin, ADM, "TKT-2026-999999", "a.txt", b"x").status_code == 404
    assert count_rows(db) == 0


def test_admin_has_no_five_file_limit(admin, my_ticket):
    n = my_ticket.ticket_number
    for i in range(6):
        assert upload(admin, ADM, n, f"f{i}.txt", b"x").status_code == 201


def test_admin_can_delete_any_file_and_file_is_removed(admin, employee_client, my_ticket, db):
    n = my_ticket.ticket_number
    att = upload(employee_client, EMP, n, "a.txt", b"x").json()
    db.expire_all()
    path = on_disk(db.scalars(select(TicketAttachment)).one().storage_path)

    assert admin.delete(f"{ADM}/{n}/attachments/{att['id']}").status_code == 204
    assert not path.exists()
    assert count_rows(db) == 0
    audit = db.scalars(select(AuditLog).where(AuditLog.action == "attachment_deleted")).one()
    assert audit.admin_id is not None
    assert audit.details["uploader_type"] == "Employee"
    assert admin.delete(f"{ADM}/{n}/attachments/{att['id']}").status_code == 404


def test_admin_attachment_id_from_another_ticket_is_404(admin, my_ticket, make_ticket, db):
    emp = db.scalar(select(Employee).where(Employee.employee_id == "EMP001"))
    second = make_ticket(emp)
    att = upload(admin, ADM, my_ticket.ticket_number, "a.txt", b"x").json()
    url = f"{ADM}/{second.ticket_number}/attachments/{att['id']}"
    assert admin.get(f"{url}/download").status_code == 404
    assert admin.delete(url).status_code == 404


def test_admin_attachment_access_rules(
    client, make_client, make_admin, employee_client, admin, my_ticket
):
    n = my_ticket.ticket_number
    att = upload(admin, ADM, n, "a.txt", b"x").json()
    url = f"{ADM}/{n}/attachments"

    assert client.get(url).status_code == 401
    assert employee_client.get(url).status_code == 401  # employee session is not admin
    assert employee_client.get(f"{url}/{att['id']}/download").status_code == 401

    make_admin(admin_id="TECH1", role="Technician")
    tech = make_client()
    admin_login(tech, "TECH1")
    assert tech.get(url).status_code == 403
    assert upload(tech, ADM, n, "b.txt", b"x").status_code == 403
    assert tech.get(f"{url}/{att['id']}/download").status_code == 403
    assert tech.delete(f"{url}/{att['id']}").status_code == 403


def test_admin_upload_and_delete_need_csrf_header(admin, my_ticket):
    n = my_ticket.ticket_number
    att = upload(admin, ADM, n, "a.txt", b"x").json()
    admin.headers.pop("X-Requested-With")
    assert upload(admin, ADM, n, "b.txt", b"x").status_code == 403
    assert admin.delete(f"{ADM}/{n}/attachments/{att['id']}").status_code == 403
