"""Stage 1A: authorization matrix.

Routes come from the app's OpenAPI schema, so new routes are covered
automatically. Public routes must be listed in PUBLIC on purpose.
"""
import re

import pytest

from conftest import employee_login
from main import app

WRITE = {"POST", "PUT", "PATCH", "DELETE"}

PUBLIC = {
    ("GET", "/"),
    ("GET", "/health"),
    ("GET", "/db-health"),
    ("POST", "/api/admin/auth/login"),
    ("POST", "/api/admin/auth/logout"),
    ("POST", "/api/employee/auth/login"),
    ("POST", "/api/employee/auth/logout"),
}


def _routes() -> list[tuple[str, str]]:
    found = []
    for path, item in app.openapi()["paths"].items():
        for method in item:
            if method.upper() in {"GET", "POST", "PUT", "PATCH", "DELETE"}:
                found.append((method.upper(), path))
    return sorted(found)


ALL = _routes()
PROTECTED = [r for r in ALL if r not in PUBLIC]
ADMIN = [r for r in PROTECTED if r[1].startswith("/api/admin/")]
EMPLOYEE = [r for r in PROTECTED if r[1].startswith("/api/employee/")]


def _call(client, method: str, path: str):
    url = re.sub(r"\{[^}]+\}", "1", path)
    return client.request(method, url, json={} if method in WRITE else None)


def test_routes_were_discovered():
    """Guards against a silent empty matrix."""
    assert len(ADMIN) >= 20, f"only {len(ADMIN)} admin routes found"
    assert len(EMPLOYEE) >= 8, f"only {len(EMPLOYEE)} employee routes found"


def test_route_inventory():
    """Run with -s to print every route. Fails if a route is not classified."""
    for method, path in ALL:
        tag = "public" if (method, path) in PUBLIC else "protected"
        print(f"{tag:9} {method:6} {path}")
    unclassified = [r for r in PROTECTED if r not in ADMIN and r not in EMPLOYEE]
    assert unclassified == [], f"Unclassified routes: {unclassified}"


@pytest.mark.parametrize("method,path", ADMIN + EMPLOYEE)
def test_no_session_gets_401(client, method, path):
    assert _call(client, method, path).status_code == 401


def test_employee_session_cannot_use_admin_routes(make_employee, make_client):
    make_employee()
    c = make_client()
    assert employee_login(c).status_code == 200
    bad = []
    for method, path in ADMIN:
        code = _call(c, method, path).status_code
        if code not in (401, 403):
            bad.append((method, path, code))
    assert bad == []


def test_admin_session_cannot_use_employee_routes(admin_client):
    bad = []
    for method, path in EMPLOYEE:
        code = _call(admin_client, method, path).status_code
        if code not in (401, 403):
            bad.append((method, path, code))
    assert bad == []