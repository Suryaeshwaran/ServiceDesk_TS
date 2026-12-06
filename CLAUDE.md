# CLAUDE.md

# ServiceDesk — Project Guidelines

## 1. Project Overview

ServiceDesk is a web-based IT support ticket management application designed for a small shipping company.

The application allows employees to raise IT support tickets and IT administrators to manage, assign, track and resolve them.

### Project Goals

- Simple employee ticket submission.
- Centralized IT ticket management.
- Ticket assignment and status tracking.
- Communication between employees and IT administrators.
- Ticket history and audit tracking.
- Secure administrator authentication.
- Responsive web interface.
- Low-cost, maintainable and open-source-friendly architecture.

### Expected Usage

- Approximately 200 employees.
- Approximately 30–50 simultaneous users.
- Browser-based application.
- Linux server deployment.

---

## 2. Technology Stack

### Frontend

- React
- TypeScript
- Vite
- HTML5
- CSS

### Backend

- Python 3.13
- FastAPI
- SQLAlchemy 2.0
- Alembic
- Pydantic

### Database

- PostgreSQL 17
- Docker
- Docker Compose

### Development Environment

- macOS (Apple Silicon M2)
- Visual Studio Code
- Node.js and npm
- Python and uv
- Git and GitHub

---

## 3. Project Structure

Current project structure. Generated and runtime folders are not listed: `node_modules/`, `.venv/`, `dist/`, `__pycache__/` and `backend/storage/` (uploaded files, never committed).

```text
serviceDesk_TS/
│
├── backend/
│   ├── migration/
│   │   ├── versions/                Alembic migrations (8); never edit applied ones
│   │   ├── env.py
│   │   ├── README
│   │   └── script.py.mako
│   ├── src/backend/__init__.py      unused `uv init` scaffolding (not part of the app)
│   │
│   ├── main.py                      FastAPI app, router registration, health endpoints
│   ├── database.py                  engine, session factory, get_db dependency
│   ├── models.py                    SQLAlchemy models (11 tables)
│   ├── schemas.py                   Pydantic request and response schemas
│   ├── security.py                  Argon2id hashing, session tokens, password rules
│   ├── ticket_rules.py              statuses, priorities, allowed status transitions
│   ├── ticket_service.py            ticket numbers, ticket and employee creation
│   ├── attachment_service.py        upload validation and file storage
│   │
│   ├── admin_auth.py                /api/admin/auth: login, logout, me, roles, CSRF guard, rate limit
│   ├── admin_tickets.py             /api/admin/tickets: list, detail, assignment, priority, status
│   ├── admin_ticket_content.py      /api/admin/tickets/{number}/comments and /attachments
│   ├── admin_dashboard.py           /api/admin/dashboard, /dashboard/statistics, /lookups
│   ├── admin_audit.py               /api/admin/audit (read-only)
│   ├── admin_categories.py          /api/admin/categories
│   ├── admin_admins.py              /api/admin/admins, including /me/password
│   ├── admin_reports.py             /api/admin/reports: summary, workload, ticket export (CSV)
│   ├── employee_portal.py           /api/employee: identify, tickets, comments, attachments
│   │
│   ├── create_admin.py              command line: create an administrator
│   ├── reset_admin_password.py      command line: reset a password (signs that admin out)
│   ├── alembic.ini
│   ├── pyproject.toml
│   ├── uv.lock
│   ├── .python-version
│   ├── .env                         backend settings (not committed)
│   ├── .gitignore
│   └── README.md
│
├── database/                        reserved; currently empty
│
├── frontend/
│   ├── public/                      favicon.svg, icons.svg
│   ├── src/
│   │   ├── api/                     client.ts (fetch helper), adminAuth.ts, adminPortal.ts, employeePortal.ts
│   │   ├── components/              reusable parts (see below)
│   │   ├── pages/                   one file per page, with its CSS (see below)
│   │   ├── types/                   admin.ts, employee.ts, ticket.ts
│   │   ├── assets/                  unused Vite template images
│   │   ├── App.tsx                  routes
│   │   ├── App.css                  unused Vite template styles
│   │   ├── adminContext.ts          admin session context and useAdmin hook
│   │   ├── dayUtils.ts              date helpers
│   │   ├── employeeIdentity.ts      employee identity kept in sessionStorage
│   │   ├── format.ts                date, file size and duration formatting
│   │   ├── reportDates.ts           report date range presets
│   │   ├── ticketOptions.ts         status and priority lists
│   │   ├── index.css                global styles
│   │   └── main.tsx
│   ├── index.html
│   ├── vite.config.ts               dev server proxy: /api → http://127.0.0.1:8000
│   ├── package.json
│   ├── package-lock.json
│   ├── eslint.config.js
│   ├── tsconfig.json, tsconfig.app.json, tsconfig.node.json
│   ├── .gitignore
│   └── README.md
│
├── docker-compose.yml               PostgreSQL service
├── .env                             Docker Compose variables (not committed)
├── .gitignore
└── CLAUDE.md
```

Frontend components (`frontend/src/components/`):

- `AdminLayout` — admin shell: session check, header navigation, log out.
- `AdminTicketControls`, `AdminTicketComments`, `AdminTicketAttachments` — parts of the admin ticket page.
- `TicketComments`, `TicketAttachments` — parts of the employee ticket page.
- `DashboardStatistics`, `DailyChart`, `BarList` — dashboard statistics (plain SVG and CSS, no chart library).
- `BrandTitle` — application brand title.

Application routes:

| Route | Page |
| --- | --- |
| `/` | Employee identification |
| `/portal` | Employee home |
| `/portal/new` | Raise a ticket |
| `/portal/tickets` | My tickets |
| `/portal/tickets/:ticketNumber` | Ticket details, comments, attachments |
| `/admin` | Administrator login |
| `/admin/dashboard` | Dashboard: counts and statistics |
| `/admin/tickets` | Ticket list, filters and search |
| `/admin/tickets/:ticketNumber` | Ticket page: controls, comments, attachments, activity |
| `/admin/reports` | Reports and CSV downloads |
| `/admin/categories` | Category management |
| `/admin/admins` | Administrator management |
| `/admin/audit` | Audit log viewer |
| `/admin/account/password` | Change my password |

Do not reorganize the existing project structure without approval.

---

## 4. Application Portals

The application has two separate portals.

### 4.1 Employee Portal

Default route:

`/`

Employees can:

- Enter Employee ID. Name is required only on the first login (unregistered Employee ID) and optional afterwards.
- Submit new IT support tickets.
- View their previously submitted tickets.
- View ticket status and priority.
- Add comments to their tickets.
- Upload supporting attachments.
- View ticket history where appropriate.

#### Employee Identification Rules

- Employee ID is the unique employee identifier.
- Employee Name is descriptive information only.
- Employee lookup must use Employee ID only.
- Never use Employee Name for employee lookup or ticket ownership.
- If an Employee ID does not exist, create the employee record during first ticket submission.
- If an Employee ID already exists, use the existing employee record.
- Do not create duplicate employee records because of a name mismatch.
- Do not silently overwrite an existing employee name.
- Identification: an unregistered Employee ID requires a name, which is confirmed before the first ticket is submitted.
- A registered Employee ID can log in with the ID alone; the stored name is used.
- If a name is entered for a registered ID and it differs from the stored name, the employee chooses to keep the stored name or update it (audited as `employee_name_corrected`). If it matches, login continues directly.
- The identify endpoint stays read-only; employee records are still created only when the first ticket is submitted.

**Security limitation:**

Employee ID and Name are not authentication credentials.

Anyone who knows an employee ID may potentially access that employee's tickets under this design. Do not describe this portal as securely authenticated.

Keep this limitation documented and do not introduce claims of verified employee identity.

### 4.2 Administrator Portal

Default route:

`/admin`

Administrator login requires:

- Administrator ID
- Password

Administrators can:

- View all support tickets.
- Assign tickets to administrators.
- Change ticket priority.
- Update ticket status.
- Communicate through ticket comments.
- View and manage attachments.
- Record resolution details.
- Manage ticket categories.
- Review ticket history.
- View audit logs.
- Manage administrator accounts and roles.

---

## 5. Authentication and Authorization

Administrator authentication must follow these requirements:

- Secure password hashing using Argon2id.
- Administrator passwords: 8 to 128 characters.
- Never store plaintext passwords.
- Secure HTTP-only session cookies.
- Session expiration and logout.
- Session revocation.
- Login rate limiting.
- Backend authorization on every protected endpoint.
- Role-based access control.
- HTTPS in production.
- Audit logging for security-sensitive operations.

Do not rely on hiding frontend controls as an authorization mechanism.

Employees and administrators must remain separate account types.

Employees do not have administrator passwords.

---

## 6. Database Design

PostgreSQL is the primary database.

SQLAlchemy models define the database structure.

Alembic manages database schema migrations.

### Current Database Tables

| Table              | Purpose                 |
| ------------------ | ----------------------- |
| employees          | Employee information    |
| roles              | Administrator roles     |
| admin_users        | Administrator accounts |
| ticket_categories  | Ticket categories       |
| tickets            | Support tickets         |
| ticket_comments    | Ticket conversations    |
| ticket_attachments | Attachment metadata    |
| ticket_history     | Ticket change history   |
| audit_logs         | Administrator activity |
| admin_sessions     | Administrator sessions |
| ticket_number_counters | Per-year ticket number counters |

There are currently 11 application tables.

### Important Relationships

- One employee can create multiple tickets.
- One role can be assigned to multiple administrators.
- One administrator can be assigned multiple tickets.
- One ticket belongs to one employee.
- One ticket belongs to one category.
- One ticket can have multiple comments.
- One ticket can have multiple attachments.
- One ticket can have multiple history records.
- Administrator sessions belong to administrators.

### Database Rules

- Employee ID must be unique.
- Administrator ID must be unique.
- Ticket number must be unique.
- Category name must be unique.
- Ticket assignment is optional.
- Foreign keys must maintain referential integrity.
- Use appropriate database constraints.
- Avoid unnecessary duplicate information.
- Use timezone-aware timestamps.
- Never modify existing database schema manually without considering Alembic migrations.

### Migration Workflow

From the backend directory:

Generate migration:

```bash
uv run alembic revision --autogenerate -m "describe change"
```

Inspect the generated migration.

Apply migration:

```bash
uv run alembic upgrade head
```

Check current revision:

```bash
uv run alembic current
```

Do not automatically apply migrations without reviewing generated changes.

Never delete existing migration files or modify applied migration history casually.

---

## 7. Ticket Management

### Ticket Fields

- Ticket number
- Employee
- Category
- Subject
- Description
- Requested priority
- Current priority
- Status
- Assigned administrator
- Resolution notes
- Due date
- Created timestamp
- Updated timestamp
- Resolved timestamp
- Closed timestamp

### Ticket Categories

Initial categories:

1. Hardware
2. Software
3. Network
4. Email
5. Printer
6. Server
7. Access / Permission
8. Other

Categories must be maintained in the `ticket_categories` table.

### Priority Levels

- Low
- Medium
- High
- Critical

Employees can suggest a priority.

Administrators can change the working priority.

The `requested_priority` field stores the employee's suggestion.

The `priority` field stores the current priority.

### Ticket Status

Statuses:

- Open
- In Progress
- Pending
- Resolved
- Closed

Rules (validated by the backend):

- Allowed transitions: Open → In Progress, Pending, Resolved; In Progress → Pending, Resolved, Open; Pending → In Progress, Resolved; Resolved → Closed, or reopen to In Progress. Resolving requires resolution notes. Reopening clears the resolution notes and resolved date (the history keeps them).
- Closed is final: a closed ticket cannot change status, priority or assignment. Comments and attachments are still allowed.
- All admin write endpoints require the header `X-Requested-With: ServiceDesk` (extra CSRF guard on top of SameSite=Lax cookies).

A resolved ticket may be reopened when necessary.

Ticket status transitions must be validated by the backend.


---

## 8. Ticket Comments and Attachments

### Comments

Both employees and administrators can communicate through ticket comments.

Every comment must identify its author.

Supported author types:

- Employee
- Admin

The database must ensure that exactly one corresponding author ID is populated.

### Attachments

Attachments store metadata in PostgreSQL.

Actual file contents must be stored separately using a suitable file-storage mechanism.

Store:

- Original filename
- Storage path
- Content type
- File size
- Ticket reference
- Uploader information
- Upload timestamp


Implement file-size limits, allowed file types and secure file handling.

Never trust a filename or content type supplied by a client.

- Employees can delete attachments they uploaded themselves, except on Closed tickets. Deletion removes the file and is recorded in `audit_logs` (`attachment_deleted`). Anyone who knows an Employee ID can delete that employee's own uploads.

---

## 9. Ticket History and Audit Logging

### Ticket History

Record important ticket changes, including:

- Ticket creation
- Status changes
- Priority changes
- Assignment changes
- Resolution
- Reopening
- Closure

Maintain old and new values where applicable.

### Audit Logs

Audit actions currently recorded:

- Sign-in: `login_success`, `login_failed`, `login_rate_limited`, `logout`, `access_denied`
- Tickets: `ticket_assigned`, `ticket_priority_changed`, `ticket_status_changed`
- Attachments (employees and admins): `attachment_uploaded`, `attachment_deleted`
- Employees: `employee_name_corrected`
- Categories: `category_created`, `category_updated`, `category_deactivated`, `category_reactivated`
- Administrators: `admin_created`, `admin_updated`, `admin_deactivated`, `admin_reactivated`, `admin_password_reset`, `admin_password_changed`, `admin_password_change_failed`
- Reports: `report_exported`

Audit records should not be silently modified or deleted through normal application workflows.

---

## 10. Development Commands

### Start PostgreSQL

From the project root:

```bash
docker compose up -d
```

Check container status:

```bash
docker ps
```

Stop PostgreSQL:

```bash
docker compose down
```

Do not use `docker compose down -v` unless intentionally deleting the development database volume.

### Start Backend

From the backend directory:

```bash
uv run uvicorn main:app --reload
```

Backend:

`http://127.0.0.1:8000`

API documentation:

`http://127.0.0.1:8000/docs`

Health endpoint:

`http://127.0.0.1:8000/health`

Database health endpoint:

`http://127.0.0.1:8000/db-health`

### Start Frontend

From the frontend directory:

```bash
npm run dev
```

Vite development server:

`http://localhost:5173`

Install frontend dependencies:

```bash
npm install
```

Build frontend:

```bash
npm run build
```

---
### Administrator accounts (command line)

From the backend directory:

```bash
uv run python create_admin.py
uv run python reset_admin_password.py
```

Administrators are normally managed in the portal (`/admin/admins`). These scripts are the recovery route, for example to create the first administrator or to regain access when nobody can sign in. The reset script also signs that administrator out everywhere.


### Configuration (`backend/.env`, never committed)

| Variable | Purpose | Default |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection string | required |
| `COOKIE_SECURE` | `true` in production (HTTPS only cookies) | `false` |
| `APP_TIMEZONE` | Company timezone for ticket-number years, statistics and reports | `Asia/Kolkata` |
| `ATTACHMENT_DIR` | Where uploaded files are stored | `backend/storage/attachments` |
| `EXPORT_MAX_ROWS` | Row limit of the ticket export | `10000` |
| `LOGIN_WINDOW_MINUTES`, `LOGIN_MAX_FAILED_PER_ADMIN_ID`, `LOGIN_MAX_FAILED_PER_IP` | Login rate limiting | `15`, `10`, `20` |

## 11. Development Guidelines

Follow these rules whenever making changes.

### General

- Understand the existing code before modifying it.
- Explain the proposed change before implementing complex features.
- Work incrementally.
- Avoid unnecessary dependencies.
- Prefer simple, maintainable solutions.
- Do not introduce unnecessary abstractions.
- Do not change unrelated files.
- Preserve existing functionality.
- Do not invent requirements.
- Ask for clarification when important business rules are unclear.

### Backend

- Use FastAPI for API development.
- Use SQLAlchemy 2.0 ORM.
- Use Pydantic schemas for request and response validation.
- Keep database models, API schemas and business logic separate as the project grows.
- Use dependency injection for database sessions.
- Handle exceptions properly.
- Validate input on the backend.
- Use transactions for operations involving multiple database changes.
- Never expose password hashes or session tokens through API responses.

### Frontend

- Use React functional components.
- Use TypeScript types and interfaces.
- Keep components reusable.
- Separate API communication from UI components.
- Handle loading, error and empty states.
- Make the interface responsive.
- Avoid duplicating business logic already implemented in the backend.

### Database

- Use Alembic for schema changes.
- Review every autogenerated migration.
- Avoid destructive database operations.
- Use indexes for frequently queried columns where appropriate.
- Use parameterized queries and ORM operations.
- Preserve foreign-key integrity.

### Git

- Do not commit `.env` files.
- Do not commit passwords, API keys or secrets.
- Do not commit `node_modules/`, `.venv/` or build output.
- Use meaningful commit messages.
- Keep the repository clean.

---

## 12. Testing and Data Management

Maintain a clear separation between reference data, test data and production data.

### Reference Data

Keep:

- Default ticket categories.
- Administrator role.

### Test Data

Temporary test records may include:

- Employees
- Administrator accounts
- Tickets
- Comments
- Attachments
- Ticket history
- Audit logs
- Sessions

Clean up test data after testing when appropriate.

Do not delete reference data during test cleanup.

### Database Environments

Maintain separate development and production databases.

Never run test cleanup scripts against production.

Never reset or drop a database without explicit confirmation.

---

## 13. Implementation Roadmap

Follow this development sequence.

### Phase 1 — Foundation

- [x] React + TypeScript frontend setup.
- [x] FastAPI backend setup.
- [x] PostgreSQL Docker setup.
- [x] SQLAlchemy setup.
- [x] Alembic setup.
- [x] Initial 10 database tables.
- [x] Database schema verification.
- [x] Insert initial reference data.

### Phase 2 — Administrator Authentication

- [x] Administrator login.
- [x] Password hashing.
- [x] Session management.
- [x] Logout.
- [x] Authorization.
- [x] Role management.
    - Single role (`Administrator`) held as reference data; no role CRUD endpoints.
    - Roles are enforced by `require_roles()`. New roles can be added later via a migration if needed.
- [x] Login rate limiting.
  - 10 failed attempts per admin ID and 20 per IP within 15 minutes, then 429.
  - Counted from `audit_logs` (`login_failed`); blocked attempts logged as `login_rate_limited`.
  - Production: Nginx must pass the real client IP (X-Forwarded-For) and uvicorn must run with --proxy-headers; add Nginx `limit_req` on the login endpoint.

### Phase 3 — Employee Portal

- [x] Employee identification.
    - Name is required only on first login (unregistered ID); after that the ID alone is enough and the name is optional. A blank name uses the stored name. A different name entered for a registered ID shows the keep or update choice. Employees can correct their own stored name without authentication. Every correction is recorded in `audit_logs` (`employee_name_corrected`, with old and new names and client IP) and can be reviewed in the audit log viewer. There is no admin-side name edit; abuse is reversed with SQL until the employee login is reworked.
- [x] Ticket submission.    
    - Ticket numbers use the format `TKT-<year>-<6-digit number>` (for example `TKT-2026-000123`). The number restarts at 1 each year and is taken atomically from `ticket_number_counters` inside the ticket-creation transaction. The year follows the `APP_TIMEZONE` setting.
- [x] Employee record creation.
    - Employee record creation happens only on successful completion of Ticket creation.
- [x] Employee ticket listing.
- [x] Ticket details.
    - When Phase 4 builds admin status and priority changes, history entries for them must use field_name of status and priority to show up here.
- [x] Ticket comments.
    - Anyone who knows an Employee ID can also post comments on that employee's tickets; the comment appears as written by that employee.
- [x] Attachment upload.
    - Limits: 10 MB per file and 5 files per ticket; PNG, JPG, PDF, TXT, LOG, CSV, DOCX and XLSX only. File type is verified from the file contents. Files are stored under random names in `ATTACHMENT_DIR` (default `backend/storage/attachments`, not committed) and served only through the owner-checked download endpoint as forced downloads. No virus scanning.
    - Anyone who knows an Employee ID can upload to and download from that employee's tickets.
    - Employees can delete their own attached files as needed, except when the ticket is closed.
    - Admins can download, upload and delete any attachment, even on closed tickets; admin uploads and deletes are recorded in `audit_logs`. Admin uploads are not capped, and the 5-file limit counts only the employee's own uploads.

### Phase 4 — Administrator Portal

- [x] Administrator dashboard.
- [x] Ticket listing.
- [x] Ticket filtering and searching.
- [x] Ticket assignment.
- [x] Priority management.
- [x] Status management.    
- [x] Ticket comments.
    - Admin comments appear to employees as "IT support"; there are no internal-only notes.
- [x] Attachment management.
    - Admins can download, upload and delete any attachment; admin uploads are not capped, and the 5-file limit counts only the employee's own uploads.
- [x] Resolution and closure.
    - Every admin change writes `ticket_history` and `audit_logs` in one transaction. History entries for status and priority are the ones employees can see.

### Phase 5 — Management and Reporting

- [x] Ticket history.
  - Shown per ticket on the admin ticket page (Activity, with admin names). Employees see only status and priority changes.
- [x] Audit log viewer.
  - Read-only page at `/admin/audit`: filters for action, entity type, administrator and dates (company timezone, `APP_TIMEZONE`), plus a search on entity ID or IP address; 50 per page. There are no endpoints to change or delete audit records.
- [x] Category management.
  - Page at `/admin/categories`: add, rename, edit description, deactivate and reactivate. Names are unique ignoring case; categories cannot be deleted and at least one must stay active. Deactivated categories are hidden from the new-ticket form but remain on existing tickets and in admin filters. Every change is recorded in `audit_logs`.
- [x] Administrator management.
  - Page at `/admin/admins`: add administrators (ID: 3 to 50 letters, digits, dots, hyphens, underscores, unique ignoring case; password 8 to 128 characters), rename, deactivate and reactivate, and reset another administrator's password. Accounts cannot be deleted. You cannot deactivate yourself, and at least one administrator always stays active. Deactivating or resetting a password signs that administrator out everywhere. Deactivating does not unassign their tickets.
  - Each administrator changes their own password at `/admin/account/password` (needs the current password; signs out their other sessions; 10 wrong attempts in 15 minutes locks further attempts). Every change is recorded in `audit_logs`; passwords are never stored in plaintext or logged.
  - `create_admin.py` and `reset_admin_password.py` stay as the recovery route if nobody can sign in.

- [x] Dashboard statistics.
  - Below the count cards on the admin dashboard: a period selector (7, 30 or 90 days, kept in the address bar), tickets created and resolved per day, tickets by category (created in the period and active now), active tickets per administrator, average time to resolve, and the five oldest active tickets. Days follow `APP_TIMEZONE`. "Resolved" counts tickets that are currently Resolved or Closed, on the day they were resolved. Charts are plain SVG and CSS, with no chart library.
- [x] Reports.
  - Page at `/admin/reports` with a shared date range (presets for the last 7, 30 and 90 days, this month and last month, or custom; at most 366 days; whole days in the company timezone, `APP_TIMEZONE`; end date included).
  - Summary: tickets by category, priority and status (created, resolved, active now, average time to resolve), and administrator workload (credited to the current assignee). Both have a CSV download.
  - Ticket export: CSV of tickets created in the range, filtered like the ticket list; optional description and resolution notes; at most 10,000 rows (`EXPORT_MAX_ROWS`); UTF-8 with a byte-order mark; text cells starting with `=`, `+`, `-`, `@`, tab or carriage return get a leading apostrophe to stop spreadsheet formulas. Every CSV download is recorded in `audit_logs` (`report_exported`).

### Phase 6 — Testing and Deployment

#### Checklist:

- [ ] Nginx client_max_body_size 11m; for /api/. Without it the backend still receives oversized uploads before rejecting them.
- [ ] Back up ATTACHMENT_DIR, and keep it on a Docker volume.
- [ ] Set COOKIE_SECURE=true in production, and set APP_TIMEZONE for the company's real timezone.
- [ ] Backend tests.
- [ ] Frontend tests.
- [ ] Security testing.
- [ ] Database backup and restore.
- [ ] Docker deployment.
- [ ] Linux server setup.
- [ ] Nginx reverse proxy.
- [ ] HTTPS configuration.
- [ ] Production deployment.

---

## 14. Important Instructions for Claude

Before making any code changes:

1. Inspect the relevant existing files.
2. Understand the current project structure.
3. Identify dependencies and affected components.
4. Explain the proposed changes briefly.
5. Modify only the files required for the task.
6. Do not overwrite existing working code unnecessarily.
7. Do not modify database migrations that have already been applied.
8. Generate a new Alembic migration for schema changes.
9. Never delete database records without explicit approval.
10. Provide the exact commands needed to verify the changes.

When providing code changes:

- Mention the exact filename.
- Provide complete code when creating a new file.
- For small changes, show the exact section to modify.
- Avoid unrelated refactoring.
- Explain important technical decisions in simple language.

**Primary objective:** Build a reliable, secure, maintainable and practical IT ServiceDesk application without unnecessary complexity.
