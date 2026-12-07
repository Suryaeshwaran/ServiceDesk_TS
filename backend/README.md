# ServiceDesk Backend

FastAPI backend for the ServiceDesk IT support application. The project rules are in the root `CLAUDE.md`; this file covers running and operating the backend.

## Requirements

- Python 3.13 and [uv](https://docs.astral.sh/uv/)
- PostgreSQL 17 (started with `docker compose up -d` from the project root)

## Setup

From this `backend/` directory:

```bash
uv sync
```

Create `backend/.env` (not committed). See the configuration table below.

Apply database migrations:

```bash
uv run alembic upgrade head
uv run alembic current
```

## Run

```bash
uv run uvicorn main:app --reload
```

- API: `http://127.0.0.1:8000`
- API documentation: `http://127.0.0.1:8000/docs`
- Health: `http://127.0.0.1:8000/health`
- Database health: `http://127.0.0.1:8000/db-health`

## Configuration (`.env`)

| Variable | Purpose | Default |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection string | required |
| `COOKIE_SECURE` | `true` in production (HTTPS only cookies) | `false` |
| `APP_TIMEZONE` | Company timezone for ticket-number years, statistics and reports | `Asia/Kolkata` |
| `ATTACHMENT_DIR` | Where uploaded files are stored | `backend/storage/attachments` |
| `EXPORT_MAX_ROWS` | Row limit of the ticket export | `10000` |
| `LOGIN_WINDOW_MINUTES`, `LOGIN_MAX_FAILED_PER_ADMIN_ID`, `LOGIN_MAX_FAILED_PER_IP` | Login rate limiting (admin logins; employee logins use the same numbers for their own counts) | `15`, `10`, `20` |

Set `COOKIE_SECURE=true` and `APP_TIMEZONE` to the company's real timezone in production.

## Accounts and sign-in

### Administrators

- Signed in at `/admin` with an Administrator ID and password (Argon2id hashed, 8 to 128 characters).
- Session cookie `sd_admin_session`: HTTP-only, 8 hours, revocable.
- Managed in the portal at `/admin/admins`.

### Employees

- Signed in at `/` with an Employee ID and password. Session cookie `sd_employee_session`: HTTP-only, 8 hours, revocable. Separate from the administrator cookie.
- Accounts are created only by administrators, at `/admin/employees`, singly or by CSV import.
- Employees may change their own password, but must enter the current password.
- Administrators may reset an employee's password without the current password. A reset signs that employee out everywhere.
- Deactivating an employee blocks sign-in and revokes sessions. Their tickets are kept.
- Employees imported or created before password login have no password until an administrator sets one.
- Employee ID and password are authentication for the portal. Identity is not verified against any company directory.

### CSV import of employees

Endpoint: `POST /api/admin/employees/import` (`dry_run=true` checks only).

- Columns, in order: `employee_id,full_name,password`. A header row with these names is optional.
- The whole file is checked first. If any row is invalid, nothing is saved and every problem is reported with its row number.
- Limits: 1 MB and 1,000 rows. UTF-8 (a byte-order mark is accepted).
- Duplicate IDs inside the file, and IDs that already exist, are reported.
- Passwords are never written to logs, audit records or error messages.

### Login protection

- Failed sign-ins are counted from `audit_logs`. Limits are per ID and per IP address within `LOGIN_WINDOW_MINUTES`.
- Blocked attempts return 429 with a `Retry-After` header and are logged as `login_rate_limited` or `employee_login_rate_limited`.
- Employee failures never count against administrator logins, and the reverse.
- Employee sign-in gives the same message for an unknown ID, a wrong password, no password set and an inactive account.

### CSRF

Every write request to `/api/admin/*` and `/api/employee/*` must send the header `X-Requested-With: ServiceDesk`, in addition to the SameSite=Lax cookie.

## Command-line account tools

Recovery route, for when nobody can sign in. Run from this directory:

```bash
uv run python create_admin.py
uv run python reset_admin_password.py
```

`reset_admin_password.py` signs that administrator out everywhere.

## Migrations

Generate and review a migration after changing `models.py`:

```bash
uv run alembic revision --autogenerate -m "describe change"
```

Inspect the generated file, then apply it with `uv run alembic upgrade head`. Never edit a migration that has already been applied.

Current head: `9394d6707dc6` (employee password columns and `employee_sessions`).

## Audit log

Every security-sensitive action is written to `audit_logs`. The table is read-only in the application: there are no endpoints to edit or delete audit records. The viewer is at `/admin/audit`.

Employee actions use `entity_type = employee` and store the Employee ID in `entity_id`. They never set `admin_id`.

## Files

| File | Purpose |
| --- | --- |
| `main.py` | FastAPI app, router registration, health endpoints |
| `database.py` | Engine, session factory, `get_db` |
| `models.py` | SQLAlchemy models |
| `schemas.py` | Request and response schemas |
| `security.py` | Argon2id hashing, session tokens, password rules |
| `admin_auth.py` | Administrator sign-in, sessions, roles, CSRF guard, rate limit |
| `employee_auth.py` | Employee sign-in, sessions, password change, `get_current_employee` |
| `employee_portal.py` | Employee tickets, comments and attachments |
| `admin_employees.py` | Administrator management of employees, including CSV import |
| `admin_admins.py` | Administrator accounts and own password change |
| `admin_tickets.py`, `admin_ticket_content.py` | Admin ticket list, detail, assignment, status, comments, attachments |
| `admin_dashboard.py`, `admin_reports.py`, `admin_audit.py`, `admin_categories.py` | Dashboard, reports and CSV export, audit viewer, categories |
| `ticket_rules.py`, `ticket_service.py`, `attachment_service.py` | Ticket rules and numbering, attachment validation and storage |

## Testing

There is no automated test suite yet (Phase 6 in `CLAUDE.md`). Behaviour is checked with in-process scripts that run inside a transaction and roll back, so no test data remains in the database.
