from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select

from models import AdminUser, AuditLog
from ticket_service import APP_TIMEZONE

BASE = "/api/admin/audit"
TZ = ZoneInfo(APP_TIMEZONE)


def at(day: date, hh: int = 12, mm: int = 0) -> datetime:
    """A moment on a company-local day."""
    return datetime.combine(day, time(hh, mm), tzinfo=TZ)


def add_log(db, **fields):
    values = dict(
        action="ticket_status_changed",
        entity_type="ticket",
        entity_id="TKT-2026-000001",
        ip_address="10.0.0.1",
        created_at=at(date(2026, 3, 10)),
    )
    values.update(fields)
    row = AuditLog(**values)
    db.add(row)
    db.commit()
    return row


def seed(db):
    add_log(db, action="login_failed", entity_type="admin_user", entity_id="ADMIN1",
            created_at=at(date(2026, 3, 10), 9), ip_address="10.0.0.5")
    add_log(db, action="ticket_status_changed", entity_type="ticket",
            entity_id="TKT-2026-000010", created_at=at(date(2026, 3, 11), 9))
    add_log(db, action="report_exported", entity_type="report",
            entity_id="tickets", created_at=at(date(2026, 3, 12), 9), ip_address="192.168.1.20")
    add_log(db, action="ticket_status_changed", entity_type="ticket",
            entity_id="ABC_100%", created_at=at(date(2026, 3, 12), 10))


# ---------- access ----------


def test_audit_needs_admin_login(client):
    assert client.get(BASE).status_code == 401
    assert client.get(f"{BASE}/filters").status_code == 401


def test_employee_cannot_read_audit(make_client, make_employee):
    from conftest import employee_login

    make_employee()
    c = make_client()
    assert employee_login(c).status_code == 200
    assert c.get(BASE).status_code in (401, 403)


def test_audit_is_read_only(admin_client):
    assert admin_client.post(BASE, json={}).status_code == 405
    assert admin_client.delete(f"{BASE}/1").status_code in (404, 405)


# ---------- listing and paging ----------


def test_newest_first_and_total(admin_client, db):
    seed(db)
    body = admin_client.get(BASE).json()
    # 4 seeded rows plus the sign-in row written by the admin_client fixture
    assert body["total"] == 5
    times = [item["created_at"] for item in body["items"]]
    assert times == sorted(times, reverse=True)



def test_paging_splits_the_rows(admin_client, db):
    for i in range(7):
        add_log(db, entity_id=f"TKT-P-{i}", created_at=at(date(2026, 3, 1), 9 + i))
    first = admin_client.get(BASE, params={"page_size": 3, "page": 1}).json()
    second = admin_client.get(BASE, params={"page_size": 3, "page": 2}).json()
    ids_1 = {i["id"] for i in first["items"]}
    ids_2 = {i["id"] for i in second["items"]}
    assert len(first["items"]) == 3 and len(second["items"]) == 3
    assert ids_1.isdisjoint(ids_2)
    assert first["total"] == second["total"]


def test_page_size_above_100_is_refused(admin_client):
    assert admin_client.get(BASE, params={"page_size": 101}).status_code == 422


def test_page_zero_is_refused(admin_client):
    assert admin_client.get(BASE, params={"page": 0}).status_code == 422


def test_actor_label_for_admin_and_failed_login(admin_client, db, make_admin):
    admin = db.scalar(select(AdminUser).where(AdminUser.admin_id == "ADMIN1"))
    add_log(db, action="ticket_status_changed", admin_id=admin.id, entity_type="ticket",
            entity_id="TKT-1")
    add_log(db, action="login_failed", entity_type="admin_user", entity_id="GHOST")
    items = admin_client.get(BASE).json()["items"]
    by_action = {(i["action"], i["entity_id"]): i for i in items}
    assert by_action[("ticket_status_changed", "TKT-1")]["actor"] == "Test Admin (ADMIN1)"
    assert by_action[("login_failed", "GHOST")]["actor"] == "Not signed in (ID tried: GHOST)"


# ---------- filters ----------


def test_filter_by_action_and_entity_type(admin_client, db):
    seed(db)
    rows = admin_client.get(BASE, params={"action": "ticket_status_changed"}).json()["items"]
    assert rows and all(r["action"] == "ticket_status_changed" for r in rows)
    rows = admin_client.get(BASE, params={"entity_type": "report"}).json()["items"]
    assert [r["action"] for r in rows] == ["report_exported"]


def test_filter_by_administrator(admin_client, db, make_admin):
    other = make_admin(admin_id="ADMIN2", password="Other-Pass-123")
    add_log(db, admin_id=other.id, entity_type="ticket", entity_id="TKT-OTHER")
    pk = other.id
    rows = admin_client.get(BASE, params={"admin_id": pk}).json()["items"]
    assert [r["entity_id"] for r in rows] == ["TKT-OTHER"]


def test_unknown_filter_returns_nothing_not_error(admin_client, db):
    seed(db)
    body = admin_client.get(BASE, params={"action": "does_not_exist"}).json()
    assert body["items"] == [] and body["total"] == 0


def test_filter_options_list_distinct_values(admin_client, db):
    seed(db)
    body = admin_client.get(f"{BASE}/filters").json()
    assert "report_exported" in body["actions"]
    assert body["actions"] == sorted(body["actions"])
    assert len(body["actions"]) == len(set(body["actions"]))
    assert "ticket" in body["entity_types"]


# ---------- search ----------


def test_search_matches_entity_id_and_ip(admin_client, db):
    seed(db)
    by_entity = admin_client.get(BASE, params={"q": "000010"}).json()["items"]
    assert [r["entity_id"] for r in by_entity] == ["TKT-2026-000010"]
    by_ip = admin_client.get(BASE, params={"q": "192.168.1"}).json()["items"]
    assert [r["entity_id"] for r in by_ip] == ["tickets"]


def test_search_is_case_insensitive(admin_client, db):
    seed(db)
    # ADMIN1 also appears on the sign-in rows, so check every match instead of a fixed count
    rows = admin_client.get(BASE, params={"q": "admin1"}).json()["items"]
    assert rows and all(r["entity_id"] == "ADMIN1" for r in rows)



def test_percent_and_underscore_match_literally(admin_client, db):
    seed(db)
    # "%" must not act as a wildcard: only ABC_100% should match "%"
    rows = admin_client.get(BASE, params={"q": "%"}).json()["items"]
    assert [r["entity_id"] for r in rows] == ["ABC_100%"]
    # "_" must not match any character: "ABC_" matches only the literal underscore row
    rows = admin_client.get(BASE, params={"q": "ABC_"}).json()["items"]
    assert [r["entity_id"] for r in rows] == ["ABC_100%"]
    rows = admin_client.get(BASE, params={"q": "ABCX"}).json()["items"]
    assert rows == []


def test_sql_injection_text_is_just_text(admin_client, db):
    seed(db)
    for payload in ["' OR '1'='1", "x'; DROP TABLE audit_logs; --", "\\", "%'--"]:
        r = admin_client.get(BASE, params={"q": payload})
        assert r.status_code == 200, payload
        assert r.json()["items"] == [], payload
    assert admin_client.get(BASE).json()["total"] >= 4


def test_search_is_length_limited(admin_client):
    assert admin_client.get(BASE, params={"q": "x" * 101}).status_code == 422


# ---------- dates (company timezone, end date inclusive) ----------


def test_date_range_includes_both_end_days(admin_client, db):
    seed(db)
    rows = admin_client.get(
        BASE, params={"date_from": "2026-03-11", "date_to": "2026-03-12"}
    ).json()["items"]
    assert sorted(r["entity_id"] for r in rows) == sorted(
        ["TKT-2026-000010", "tickets", "ABC_100%"]
    )


def test_end_of_day_is_included_and_next_midnight_is_not(admin_client, db):
    add_log(db, entity_id="LAST_SECOND", created_at=at(date(2026, 3, 10)).replace(hour=23, minute=59, second=59))
    add_log(db, entity_id="NEXT_MIDNIGHT", created_at=datetime.combine(date(2026, 3, 11), time.min, tzinfo=TZ))
    rows = admin_client.get(
        BASE, params={"date_from": "2026-03-10", "date_to": "2026-03-10"}
    ).json()["items"]
    ids = [r["entity_id"] for r in rows]
    assert "LAST_SECOND" in ids
    assert "NEXT_MIDNIGHT" not in ids


def test_start_after_end_is_refused(admin_client):
    r = admin_client.get(BASE, params={"date_from": "2026-03-12", "date_to": "2026-03-01"})
    assert r.status_code == 422


def test_invalid_date_is_refused(admin_client):
    assert admin_client.get(BASE, params={"date_from": "2026-02-31"}).status_code == 422


def test_extreme_date_does_not_crash(admin_client):
    r = admin_client.get(BASE, params={"date_from": "0001-01-01", "date_to": "9999-12-31"})
    assert r.status_code in (200, 422)
