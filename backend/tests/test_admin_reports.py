from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import select

import admin_reports
from conftest import employee_login
from models import AdminUser, AuditLog
from ticket_service import APP_TIMEZONE

TZ = ZoneInfo(APP_TIMEZONE)
BASE = "/api/admin/reports"
FROM, TO = "2026-03-10", "2026-03-12"


def at(day: str, hour: int = 12) -> datetime:
    y, m, d = map(int, day.split("-"))
    return datetime(y, m, d, hour, tzinfo=TZ)


def csv_rows(text: str) -> list[list[str]]:
    import csv
    import io

    return list(csv.reader(io.StringIO(text.lstrip("﻿"))))


def exports(db):
    db.expire_all()
    return db.scalars(
        select(AuditLog).where(AuditLog.action == "report_exported").order_by(AuditLog.id)
    ).all()


# ---------- access and date range ----------


@pytest.mark.parametrize(
    "path",
    ["summary", "summary.csv", "workload", "workload.csv", "tickets.csv", "tickets/count"],
)
def test_reports_need_admin_login(client, path):
    assert client.get(f"{BASE}/{path}").status_code == 401


def test_employee_cannot_run_reports(make_client, make_employee):
    make_employee()
    c = make_client()
    assert employee_login(c).status_code == 200
    assert c.get(f"{BASE}/summary").status_code in (401, 403)
    assert c.get(f"{BASE}/tickets.csv").status_code in (401, 403)


def test_start_after_end_is_refused(admin_client):
    r = admin_client.get(f"{BASE}/summary", params={"date_from": TO, "date_to": FROM})
    assert r.status_code == 422


def test_range_of_366_days_is_allowed_and_367_is_refused(admin_client):
    ok = admin_client.get(
        f"{BASE}/summary", params={"date_from": "2026-01-01", "date_to": "2027-01-01"}
    )  # 366 days inclusive
    assert ok.status_code == 200
    assert ok.json()["days"] == 366

    too_long = admin_client.get(
        f"{BASE}/summary", params={"date_from": "2026-01-01", "date_to": "2027-01-02"}
    )
    assert too_long.status_code == 422
    assert "366" in too_long.json()["detail"]


def test_default_range_is_last_30_days(admin_client):
    body = admin_client.get(f"{BASE}/summary").json()
    assert body["days"] == 30


def test_range_end_date_is_included(admin_client, make_employee, make_ticket, db):
    emp = make_employee()
    make_ticket(emp, created_at=at(TO, 23), status="Open")
    body = admin_client.get(f"{BASE}/summary", params={"date_from": FROM, "date_to": TO}).json()
    assert body["created_total"] == 1


# ---------- summary ----------


def test_summary_counts_by_category_priority_and_status(
    admin_client, make_category, make_employee, make_ticket
):
    emp = make_employee()
    hw = make_category(name="Hardware")
    make_category(name="Email")  # no tickets: hidden only when inactive
    make_ticket(emp, category=hw, created_at=at(FROM), priority="High", status="Open")
    make_ticket(
        emp, category=hw, created_at=at(FROM), priority="High", status="Resolved",
        resolved_at=at(FROM, 14),
    )
    body = admin_client.get(f"{BASE}/summary", params={"date_from": FROM, "date_to": TO}).json()

    cats = {r["name"]: r for r in body["by_category"]}
    assert cats["Hardware"]["created"] == 2
    assert cats["Hardware"]["resolved"] == 1
    assert cats["Hardware"]["active_now"] == 1
    assert cats["Email"]["created"] == 0

    pri = {r["name"]: r for r in body["by_priority"]}
    assert set(pri) == {"Low", "Medium", "High", "Critical"}
    assert pri["High"]["created"] == 2

    st = {r["name"]: r for r in body["by_status"]}
    assert st["Open"]["created"] == 1
    assert st["Resolved"]["created"] == 1


def test_summary_resolution_average_is_in_seconds(admin_client, make_employee, make_ticket):
    emp = make_employee()
    make_ticket(emp, created_at=at(FROM, 9), resolved_at=at(FROM, 11), status="Resolved")
    make_ticket(emp, created_at=at(FROM, 9), resolved_at=at(FROM, 13), status="Closed")
    body = admin_client.get(f"{BASE}/summary", params={"date_from": FROM, "date_to": TO}).json()
    assert body["resolved_total"] == 2
    assert body["avg_resolution_seconds"] == 3 * 3600


def test_ticket_outside_range_is_not_counted(admin_client, make_employee, make_ticket):
    emp = make_employee()
    make_ticket(emp, created_at=at("2026-02-01"), status="Open")
    body = admin_client.get(f"{BASE}/summary", params={"date_from": FROM, "date_to": TO}).json()
    assert body["created_total"] == 0


# ---------- workload ----------


def test_workload_credits_current_assignee_and_lists_unassigned_last(
    admin_client, make_employee, make_ticket, db
):
    emp = make_employee()
    my_pk = db.scalar(select(AdminUser.id).where(AdminUser.admin_id == "ADMIN1"))
    make_ticket(emp, created_at=at(FROM), assigned_to=my_pk, status="In Progress")
    make_ticket(emp, created_at=at(FROM), assigned_to=my_pk, status="Resolved",
                resolved_at=at(FROM, 15))
    make_ticket(emp, created_at=at(FROM))  # unassigned, active

    rows = admin_client.get(
        f"{BASE}/workload", params={"date_from": FROM, "date_to": TO}
    ).json()["rows"]
    assert rows[-1]["name"] == "Unassigned" and rows[-1]["admin_pk"] is None
    mine = next(r for r in rows if r["admin_pk"] == my_pk)
    assert mine["active_now"] == 1
    assert mine["resolved"] == 1
    assert rows[-1]["active_now"] == 1



# ---------- CSV downloads ----------


def test_summary_csv_has_bom_headers_and_rows(admin_client, make_category, make_employee, make_ticket):
    emp = make_employee()
    hw = make_category(name="Hardware")
    make_ticket(emp, category=hw, created_at=at(FROM), status="Open")
    r = admin_client.get(f"{BASE}/summary.csv", params={"date_from": FROM, "date_to": TO})
    assert r.status_code == 200
    assert r.text.startswith("﻿")
    assert r.headers["content-type"].startswith("text/csv")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert f"summary_{FROM}_to_{TO}.csv" in r.headers["content-disposition"]
    rows = csv_rows(r.text)
    assert rows[0][:3] == ["Group", "Name", "Created"]
    assert ["Category", "Hardware", "1", "0", "1", ""] in rows


def test_csv_export_is_audited(admin_client, db):
    admin_client.get(f"{BASE}/summary.csv", params={"date_from": FROM, "date_to": TO})
    rows = exports(db)
    assert len(rows) == 1
    assert rows[0].entity_id == "summary"
    assert rows[0].details["date_from"] == FROM
    assert rows[0].details["date_to"] == TO


def test_workload_csv_is_audited(admin_client, db):
    admin_client.get(f"{BASE}/workload.csv", params={"date_from": FROM, "date_to": TO})
    assert [r.entity_id for r in exports(db)] == ["workload"]


def test_json_reports_are_not_audited(admin_client, db):
    admin_client.get(f"{BASE}/summary", params={"date_from": FROM, "date_to": TO})
    assert exports(db) == []


# ---------- ticket export ----------


def test_ticket_export_columns_and_local_times(admin_client, make_category, make_employee, make_ticket):
    emp = make_employee(employee_id="EMP777", full_name="Ana Silva")
    hw = make_category(name="Hardware")
    make_ticket(
        emp, category=hw, created_at=at(FROM, 9), status="Resolved",
        subject="Screen flicker", description="Long text", resolution_notes="Replaced cable",
        resolved_at=at(FROM, 11), assigned_to=None,
    )
    r = admin_client.get(f"{BASE}/tickets.csv", params={"date_from": FROM, "date_to": TO})
    assert r.status_code == 200
    rows = csv_rows(r.text)
    header, data = rows[0], rows[1]
    assert header[0] == "Ticket number"
    assert "Description" not in header
    row = dict(zip(header, data))
    assert row["Employee ID"] == "EMP777"
    assert row["Employee name"] == "Ana Silva"
    assert row["Category"] == "Hardware"
    assert row["Subject"] == "Screen flicker"
    assert row["Status"] == "Resolved"
    assert row[f"Created ({APP_TIMEZONE})"] == f"{FROM} 09:00"
    assert row["Hours to resolve"] == "2.0"


def test_include_text_adds_description_and_resolution(admin_client, make_employee, make_ticket):
    emp = make_employee()
    make_ticket(emp, created_at=at(FROM), description="Details here", resolution_notes="Fixed")
    r = admin_client.get(
        f"{BASE}/tickets.csv", params={"date_from": FROM, "date_to": TO, "include_text": "true"}
    )
    rows = csv_rows(r.text)
    assert rows[0][-2:] == ["Description", "Resolution notes"]
    assert rows[1][-2:] == ["Details here", "Fixed"]


def test_ticket_export_only_includes_tickets_created_in_range(
    admin_client, make_employee, make_ticket
):
    emp = make_employee()
    make_ticket(emp, created_at=at(FROM), subject="In range")
    make_ticket(emp, created_at=at("2026-02-01"), subject="Too early")
    make_ticket(emp, created_at=at("2026-04-01"), subject="Too late")
    rows = csv_rows(
        admin_client.get(f"{BASE}/tickets.csv", params={"date_from": FROM, "date_to": TO}).text
    )
    subjects = [r[5] for r in rows[1:]]
    assert subjects == ["In range"]


def test_ticket_export_applies_status_filter(admin_client, make_employee, make_ticket):
    emp = make_employee()
    make_ticket(emp, created_at=at(FROM), status="Open", subject="Open one")
    make_ticket(emp, created_at=at(FROM), status="Closed", subject="Closed one")
    rows = csv_rows(
        admin_client.get(
            f"{BASE}/tickets.csv", params={"date_from": FROM, "date_to": TO, "status": "Closed"}
        ).text
    )
    assert [r[5] for r in rows[1:]] == ["Closed one"]


def test_formula_text_is_neutralised(admin_client, make_employee, make_ticket):
    emp = make_employee()
    make_ticket(emp, created_at=at(FROM), subject='=HYPERLINK("http://evil")')
    make_ticket(emp, created_at=at(FROM), subject="+1 920 cmd")
    make_ticket(emp, created_at=at(FROM), subject="-2+3")
    make_ticket(emp, created_at=at(FROM), subject="@SUM(A1)")
    make_ticket(emp, created_at=at(FROM), subject="normal text")
    rows = csv_rows(
        admin_client.get(f"{BASE}/tickets.csv", params={"date_from": FROM, "date_to": TO}).text
    )
    subjects = sorted(r[5] for r in rows[1:])
    assert subjects == sorted([
        "'=HYPERLINK(\"http://evil\")",
        "'+1 920 cmd",
        "'-2+3",
        "'@SUM(A1)",
        "normal text",
    ])


def test_export_count_endpoint_matches_rows(admin_client, make_employee, make_ticket):
    emp = make_employee()
    make_ticket(emp, created_at=at(FROM))
    make_ticket(emp, created_at=at(FROM))
    body = admin_client.get(
        f"{BASE}/tickets/count", params={"date_from": FROM, "date_to": TO}
    ).json()
    assert body["count"] == 2
    assert body["limit"] == admin_reports.MAX_EXPORT_ROWS


def test_export_is_refused_above_the_row_limit(
    admin_client, make_employee, make_ticket, monkeypatch, db
):
    monkeypatch.setattr(admin_reports, "MAX_EXPORT_ROWS", 2)
    emp = make_employee()
    for i in range(3):
        make_ticket(emp, created_at=at(FROM), subject=f"T{i}")
    r = admin_client.get(f"{BASE}/tickets.csv", params={"date_from": FROM, "date_to": TO})
    assert r.status_code == 422
    assert "More than 2" in r.json()["detail"]
    assert exports(db) == []  # nothing was exported, so nothing is audited


def test_export_at_exactly_the_row_limit_is_allowed(
    admin_client, make_employee, make_ticket, monkeypatch
):
    monkeypatch.setattr(admin_reports, "MAX_EXPORT_ROWS", 2)
    emp = make_employee()
    make_ticket(emp, created_at=at(FROM))
    make_ticket(emp, created_at=at(FROM))
    r = admin_client.get(f"{BASE}/tickets.csv", params={"date_from": FROM, "date_to": TO})
    assert r.status_code == 200
    assert len(csv_rows(r.text)) == 3  # header plus 2 rows


def test_ticket_export_is_audited_with_filters(admin_client, make_employee, make_ticket, db):
    emp = make_employee()
    make_ticket(emp, created_at=at(FROM), priority="High")  # matches the filter below
    admin_client.get(
        f"{BASE}/tickets.csv",
        params={"date_from": FROM, "date_to": TO, "priority": "High"},
    )
    rows = exports(db)
    assert len(rows) == 1
    assert rows[0].entity_id == "tickets"
    assert rows[0].details["rows"] == 1
    assert rows[0].details["filters"] == {"priority": "High"}
    assert rows[0].details["include_text"] is False
