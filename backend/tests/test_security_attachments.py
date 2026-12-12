"""Stage 6: attachment upload, storage and download safety."""
import io
import re
import zipfile
from types import SimpleNamespace

import pytest
from sqlalchemy import update

import attachment_service
from models import Employee, Ticket, TicketAttachment

EMP = "/api/employee"
ADM = "/api/admin"

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
JPG = b"\xff\xd8\xff\xe0" + b"0" * 16
PDF = b"%PDF-1.4\n%%EOF"


def zip_bytes(*names):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name in names:
            z.writestr(name, "x")
    return buf.getvalue()


DOCX = zip_bytes("[Content_Types].xml", "word/document.xml")
XLSX = zip_bytes("[Content_Types].xml", "xl/workbook.xml")


def up(c, base, number, name, data, ctype="application/octet-stream"):
    return c.post(
        f"{base}/tickets/{number}/attachments", files={"file": (name, data, ctype)}
    )


@pytest.fixture
def setup(employee_client, admin_client, make_ticket, db):
    emp = db.query(Employee).filter_by(employee_id="EMP001").one()
    ticket = make_ticket(emp)
    return SimpleNamespace(
        emp=employee_client, adm=admin_client, ticket=ticket, n=ticket.ticket_number
    )


GOOD = [
    ("a.png", PNG), ("a.jpg", JPG), ("a.jpeg", JPG), ("a.pdf", PDF),
    ("a.txt", b"hello"), ("a.log", b"line one"), ("a.csv", b"a,b\n1,2"),
    ("a.docx", DOCX), ("a.xlsx", XLSX), ("A.PNG", PNG),
]


@pytest.mark.parametrize("name,data", GOOD)
def test_real_files_are_accepted(setup, name, data):
    assert up(setup.emp, EMP, setup.n, name, data).status_code == 201


DISGUISED = [
    ("fake.png", b"MZ\x90\x00 program"),
    ("fake.png", b"<svg onload=alert(1)>"),
    ("fake.pdf", b"just text"),
    ("fake.txt", PNG),
    ("fake.jpg", PNG),
    ("fake.docx", zip_bytes("a.txt")),
    ("fake.docx", b"not a zip"),
    ("fake.xlsx", zip_bytes("[Content_Types].xml")),
]


@pytest.mark.parametrize("name,data", DISGUISED)
def test_files_with_the_wrong_contents_are_refused(setup, name, data):
    assert up(setup.emp, EMP, setup.n, name, data).status_code == 415


BLOCKED = [
    "evil.exe", "evil.html", "evil.svg", "evil.js", "evil.php", "evil.sh",
    "evil.bat", "evil.zip", "evil", "evil.png.exe", "evil.txt.html",
    ".htaccess", "evil.PHP",
]


@pytest.mark.parametrize("name", BLOCKED)
def test_blocked_file_types_are_refused(setup, name):
    assert up(setup.emp, EMP, setup.n, name, b"hello").status_code == 415


@pytest.mark.parametrize(
    "name",
    ["../../etc/passwd.txt", "..\\..\\win.txt", "/abs/path/x.txt", "evil.php.txt", "a" * 300 + ".txt"],
)
def test_filenames_never_control_where_files_go(setup, db, name):
    r = up(setup.emp, EMP, setup.n, name, b"hello")
    assert r.status_code == 201
    shown = r.json()["original_filename"]
    assert "/" not in shown and "\\" not in shown and len(shown) <= 255
    row = db.query(TicketAttachment).one()
    assert re.fullmatch(r"\d+/[0-9a-f]{32}\.txt", row.storage_path)
    path = attachment_service.resolve_path(row.storage_path)
    assert path is not None and path.is_relative_to(attachment_service.BASE_DIR)


def test_declared_content_type_is_ignored(setup):
    r = up(setup.emp, EMP, setup.n, "note.txt", b"hello", "text/html")
    assert r.status_code == 201
    assert r.json()["content_type"] == "text/plain"
    d = setup.emp.get(f"{EMP}/tickets/{setup.n}/attachments/{r.json()['id']}/download")
    assert d.headers["content-type"].startswith("text/plain")


def test_downloads_are_forced_and_nosniff(setup):
    r = up(setup.emp, EMP, setup.n, "note.txt", b"hello")
    att = r.json()["id"]
    for client, base in ((setup.emp, EMP), (setup.adm, ADM)):
        d = client.get(f"{base}/tickets/{setup.n}/attachments/{att}/download")
        assert d.status_code == 200
        assert "attachment" in d.headers["content-disposition"].lower()
        assert d.headers["x-content-type-options"] == "nosniff"


def test_empty_file_is_refused(setup):
    assert up(setup.emp, EMP, setup.n, "empty.txt", b"").status_code == 400


def test_file_over_10mb_is_refused(setup):
    assert up(setup.emp, EMP, setup.n, "big.txt", b"a" * (10 * 1024 * 1024 + 1)).status_code == 413


def test_file_of_exactly_10mb_is_accepted(setup):
    assert up(setup.emp, EMP, setup.n, "big.txt", b"a" * (10 * 1024 * 1024)).status_code == 201


def test_missing_file_field_is_refused(setup):
    r = setup.emp.post(f"{EMP}/tickets/{setup.n}/attachments", data={"x": "y"})
    assert r.status_code == 422


def test_employee_limit_is_5_files_and_admin_files_do_not_count(setup):
    ids = []
    for i in range(5):
        r = up(setup.emp, EMP, setup.n, f"f{i}.txt", b"hello")
        assert r.status_code == 201
        ids.append(r.json()["id"])
    assert up(setup.emp, EMP, setup.n, "f5.txt", b"hello").status_code == 409
    assert up(setup.adm, ADM, setup.n, "it.txt", b"hello").status_code == 201
    assert setup.emp.delete(f"{EMP}/tickets/{setup.n}/attachments/{ids[0]}").status_code == 204
    assert up(setup.emp, EMP, setup.n, "again.txt", b"hello").status_code == 201


def test_delete_removes_the_record_and_the_file(setup, db):
    att = up(setup.emp, EMP, setup.n, "note.txt", b"hello").json()["id"]
    path = db.get(TicketAttachment, att).storage_path
    assert attachment_service.resolve_path(path) is not None
    assert setup.emp.delete(f"{EMP}/tickets/{setup.n}/attachments/{att}").status_code == 204
    db.expire_all()
    assert db.get(TicketAttachment, att) is None
    assert attachment_service.resolve_path(path) is None


def test_closed_ticket_blocks_employee_delete_but_not_admin(setup, db):
    att = up(setup.emp, EMP, setup.n, "note.txt", b"hello").json()["id"]
    db.execute(update(Ticket).where(Ticket.id == setup.ticket.id).values(status="Closed"))
    db.commit()
    assert setup.emp.delete(f"{EMP}/tickets/{setup.n}/attachments/{att}").status_code == 409
    db.expire_all()
    assert db.get(TicketAttachment, att) is not None
    assert up(setup.emp, EMP, setup.n, "late.txt", b"hello").status_code == 201
    assert setup.adm.delete(f"{ADM}/tickets/{setup.n}/attachments/{att}").status_code == 204


def test_stored_files_are_not_reachable_by_url(setup, db, client):
    att = up(setup.emp, EMP, setup.n, "note.txt", b"hello").json()["id"]
    path = db.get(TicketAttachment, att).storage_path
    for url in (f"/{path}", f"/storage/{path}", f"/attachments/{path}", f"/static/{path}"):
        assert client.get(url).status_code == 404
