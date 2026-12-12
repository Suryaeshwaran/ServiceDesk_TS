# Security Testing (Phase 6)

Mac Dev = `cd backend`, then `uv run pytest <file> -v`. VM = Ubuntu test stack (`docker-compose.deploy.yml`).

## Progress

| Stage | Area | Where | Test file / command | Status |
| --- | --- | --- | --- | --- |
| 1 | Authorization matrix + cross-employee access | Mac Dev | `tests/test_security_authz.py tests/test_security_idor.py` | Passed |
| 2 | Authentication and sessions | Mac Dev | `tests/test_security_authn.py` | Passed |
| 3 | CSRF header on writes, CORS | Mac Dev | `tests/test_security_csrf.py` | Passed |
| 4 | Business-rule bypass | Mac Dev | `tests/test_security_rules.py` | Passed |
| 5 | Input handling (SQLi, markup, oversize, CSV import) | Mac Dev | `tests/test_security_input.py` | Passed (after F-2 fix) |
| 6 | Attachments | Mac Dev | `tests/test_security_attachments.py` | Passed |
| 7 | Infrastructure (Nginx, ports, headers) | VM | Manual checklist below | Passed (2026-12-12) |
| 8 | Dependencies and secrets | Mac Dev | `uvx pip-audit -r`, `npm audit --omit=dev`, `gitleaks detect` | Passed (2026-12-12) |
| 9 | Audit logging | Mac Dev | `tests/test_security_audit.py` | Passed |

## Findings

| ### | Stage | Finding | Severity | Fix / decision | Status |
| --- | --- | --- | --- | --- | --- |
| F-1 | 1 | `GET /api/employee/categories` works without login | Low | Fixed: `list_categories` in `employee_portal.py` now needs an employee session; removed from PUBLIC in `test_security_authz.py`; old test switched to `employee_client` | Fixed |
| F-2 | 5 | A NUL character (`\x00`) in any text field or in a ticket number in the URL makes PostgreSQL reject it and the API returns 500 | Low | Fixed: `DataError` handler in `main.py` returns 422 | Fixed |

## Accepted risks

- Plain HTTP on the LAN until HTTPS is set up (`COOKIE_SECURE=true` then).
- No virus scanning of uploads.
- Employee passwords are set by administrators; no forced change at first login.

## Stage 7 checklist (VM, 2026-12-12)

- [x] Only the Nginx port is open (no 5432 or 8000)
- [x] Security headers present, no Nginx version
- [x] `/docs` and `/openapi.json` do not expose Swagger
- [x] Upload over 11 MB returns 413
- [x] Backend container not running as root, `.env` is `600`
- [x] Backend stopped: 502 page shows no Nginx version
- [x] Spoofed `X-Forwarded-For` does not bypass the login limit; rate limit returns 429 or 503

## Stage 5 manual check (browser)

- [x] Create a ticket and a comment with `<script>alert(1)</script>` as text: it shows as plain text on the employee pages, the admin pages and the audit viewer, and no popup appears