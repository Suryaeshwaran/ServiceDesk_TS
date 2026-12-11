from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from conftest import employee_login
from ticket_service import APP_TIMEZONE

TZ = ZoneInfo(APP_TIMEZONE)
BASE = "/api/admin"


def local_day(days_ago: int, hour: int = 12) -> datetime:
    """A moment on a company-local day, the given number of days before today."""
    today = datetime.now(TZ).date()
    d = today - timedelta(days=days_ago)
    return datetime(d.year, d.month, d.day, hour, tzinfo=TZ)


def local_today_str(days_ago: int = 0) -> str:
    return (datetime.now(TZ).date() - timedelta(days=days_ago)).isoformat()


# ---------- access ----------


def test_dashboard_endpoints_need_admin_login(client):
    assert client.get(f"{BASE}/dashboard").status_code == 401
    assert client.get(f"{BASE}/lookups").status_code == 401
    assert client.get(f"{BASE}/dashboard/statistics").status_code == 401


def test_employee_cannot_see_dashboard(make_client, make_employee):
    make_employee()
    c = make_client()
    assert employee_login(c).status_code == 200
    assert c.get(f"{BASE}/dashboard").status_code in (401, 403)
    assert c.get(f"{BASE}/dashboard/statistics").status_code in (401, 403)


# ---------- summary ----------


def test_empty_summary_has_every_status_and_priority_at_zero(admin_client):
    body = admin_client.get(f"{BASE}/dashboard").json()
    assert body["total"] == 0
    assert body["unassigned"] == 0
    assert body["assigned_to_me"] == 0
    assert set(body["by_status"]) == {"Open", "In Progress", "Pending", "Resolved", "Closed"}
    assert all(v == 0 for v in body["by_status"].values())
    assert set(body["active_by_priority"]) == {"Low", "Medium", "High", "Critical"}


def test_summary_counts_status_priority_and_assignment(
    admin_client, make_admin, make_employee, make_ticket
):
    me = admin_client.get(f"{BASE}/lookups").json()["admins"][0]["id"]
    other = make_admin(admin_id="ADMIN2", password="Other-Pass-123")
    emp = make_employee()

    make_ticket(emp, status="Open", priority="High")                        # active, unassigned
    make_ticket(emp, status="In Progress", priority="High", assigned_to=me)  # active, mine
    make_ticket(emp, status="Pending", priority="Critical", assigned_to=other.id)  # active, other
    make_ticket(emp, status="Resolved", priority="Low", assigned_to=me)      # not active
    make_ticket(emp, status="Closed", priority="Low")                        # not active

    body = admin_client.get(f"{BASE}/dashboard").json()
    assert body["total"] == 5
    assert body["by_status"]["Open"] == 1
    assert body["by_status"]["In Progress"] == 1
    assert body["by_status"]["Pending"] == 1
    assert body["by_status"]["Resolved"] == 1
    assert body["by_status"]["Closed"] == 1
    # Active means Open, In Progress or Pending
    assert body["active_by_priority"] == {"Low": 0, "Medium": 0, "High": 2, "Critical": 1}
    assert body["unassigned"] == 1
    assert body["assigned_to_me"] == 1


# ---------- lookups ----------


def test_lookups_list_categories_and_admins_with_active_flags(
    admin_client, make_category, make_admin
):
    make_category(name="Hardware")
    make_category(name="Old", is_active=False)
    make_admin(admin_id="ADMIN2", full_name="Zed Admin", password="Other-Pass-123")
    body = admin_client.get(f"{BASE}/lookups").json()

    names = {c["name"]: c["is_active"] for c in body["categories"]}
    assert names == {"Hardware": True, "Old": False}

    admin_ids = {a["admin_id"]: a["is_active"] for a in body["admins"]}
    assert admin_ids == {"ADMIN1": True, "ADMIN2": True}
    assert "password_hash" not in str(body)


# ---------- statistics ----------


def test_statistics_default_window_is_30_days_ending_today(admin_client):
    body = admin_client.get(f"{BASE}/dashboard/statistics").json()
    assert body["days"] == 30
    assert body["end_date"] == local_today_str(0)
    assert body["start_date"] == local_today_str(29)
    assert len(body["daily"]) == 30
    assert body["daily"][0]["day"] == body["start_date"]
    assert body["daily"][-1]["day"] == body["end_date"]


def test_statistics_days_limits(admin_client):
    assert admin_client.get(f"{BASE}/dashboard/statistics", params={"days": 0}).status_code == 422
    assert admin_client.get(f"{BASE}/dashboard/statistics", params={"days": 367}).status_code == 422
    assert admin_client.get(f"{BASE}/dashboard/statistics", params={"days": 366}).status_code == 200


def test_daily_created_and_resolved_are_bucketed_by_company_day(
    admin_client, make_employee, make_ticket
):
    emp = make_employee()
    # Two tickets created 2 days ago, one created 5 days ago
    make_ticket(emp, created_at=local_day(2), status="Open")
    make_ticket(emp, created_at=local_day(2, 20), status="Open")
    make_ticket(emp, created_at=local_day(5), status="Open")
    # Resolved yesterday, created 3 days ago
    make_ticket(emp, created_at=local_day(3), resolved_at=local_day(1), status="Resolved")

    body = admin_client.get(f"{BASE}/dashboard/statistics", params={"days": 7}).json()
    by_day = {d["day"]: d for d in body["daily"]}
    assert by_day[local_today_str(2)]["created"] == 2
    assert by_day[local_today_str(5)]["created"] == 1
    assert by_day[local_today_str(1)]["resolved"] == 1
    assert by_day[local_today_str(2)]["resolved"] == 0
    assert body["created_total"] == 4  # 3 above plus the one created 3 days ago
    assert body["resolved_total"] == 1


def test_day_boundary_uses_company_time_not_utc(admin_client, make_employee, make_ticket):
    # 00:00 company time is still the previous day in UTC, so this catches
    # any code that buckets by the UTC date instead of the company date
    emp = make_employee()
    make_ticket(emp, created_at=local_day(2, 0), status="Open")
    body = admin_client.get(f"{BASE}/dashboard/statistics", params={"days": 7}).json()
    by_day = {d["day"]: d for d in body["daily"]}
    assert by_day[local_today_str(2)]["created"] == 1
    assert by_day[local_today_str(3)]["created"] == 0


def test_tickets_outside_the_window_are_not_counted(admin_client, make_employee, make_ticket):
    emp = make_employee()
    make_ticket(emp, created_at=local_day(40), status="Open")
    body = admin_client.get(f"{BASE}/dashboard/statistics", params={"days": 7}).json()
    assert body["created_total"] == 0
    assert body["by_category"] == [] or all(c["created"] == 0 for c in body["by_category"])


def test_average_resolution_time(admin_client, make_employee, make_ticket):
    emp = make_employee()
    start = local_day(1, 9)
    make_ticket(emp, created_at=start, resolved_at=start + timedelta(hours=2), status="Resolved")
    make_ticket(emp, created_at=start, resolved_at=start + timedelta(hours=4), status="Closed")
    body = admin_client.get(f"{BASE}/dashboard/statistics", params={"days": 7}).json()
    assert body["avg_resolution_seconds"] == 3 * 3600


def test_average_is_null_when_nothing_resolved(admin_client, make_employee, make_ticket):
    emp = make_employee()
    make_ticket(emp, created_at=local_day(1), status="Open")
    body = admin_client.get(f"{BASE}/dashboard/statistics", params={"days": 7}).json()
    assert body["avg_resolution_seconds"] is None


def test_by_category_counts_created_in_window_and_active_now(
    admin_client, make_category, make_employee, make_ticket
):
    emp = make_employee()
    hw = make_category(name="Hardware")
    sw = make_category(name="Software")
    make_ticket(emp, category=hw, created_at=local_day(1), status="Open")        # created, active
    make_ticket(emp, category=hw, created_at=local_day(1), status="Closed")      # created, not active
    make_ticket(emp, category=sw, created_at=local_day(60), status="In Progress")  # old, active

    rows = {r["name"]: r for r in admin_client.get(f"{BASE}/dashboard/statistics", params={"days": 7}).json()["by_category"]}
    assert rows["Hardware"]["created"] == 2
    assert rows["Hardware"]["active"] == 1
    assert rows["Software"]["created"] == 0
    assert rows["Software"]["active"] == 1


def test_inactive_category_with_no_activity_is_hidden(admin_client, make_category):
    make_category(name="Retired", is_active=False)
    make_category(name="Hardware")
    names = [r["name"] for r in admin_client.get(f"{BASE}/dashboard/statistics").json()["by_category"]]
    assert "Retired" not in names
    assert "Hardware" in names


def test_workload_includes_unassigned_row_last_and_counts_active_only(
    admin_client, make_employee, make_ticket
):
    emp = make_employee()
    my_pk = admin_client.get(f"{BASE}/lookups").json()["admins"][0]["id"]
    make_ticket(emp, assigned_to=my_pk, status="Open")
    make_ticket(emp, assigned_to=my_pk, status="Closed")
    make_ticket(emp)  # unassigned, active

    rows = admin_client.get(f"{BASE}/dashboard/statistics").json()["workload"]
    assert rows[-1]["name"] == "Unassigned" and rows[-1]["admin_id"] is None
    mine = next(r for r in rows if r["admin_id"] == my_pk)
    assert mine["active_tickets"] == 1
    assert rows[-1]["active_tickets"] == 1



def test_oldest_active_lists_up_to_five_in_age_order(admin_client, make_employee, make_ticket):
    emp = make_employee()
    for i in range(7):
        make_ticket(emp, created_at=local_day(10 + i), subject=f"Ticket {i}", status="Open")
    make_ticket(emp, created_at=local_day(30), subject="Done", status="Closed")

    oldest = admin_client.get(f"{BASE}/dashboard/statistics").json()["oldest_active"]
    assert len(oldest) == 5
    subjects = [t["subject"] for t in oldest]
    assert subjects == ["Ticket 6", "Ticket 5", "Ticket 4", "Ticket 3", "Ticket 2"]
    assert "Done" not in subjects
