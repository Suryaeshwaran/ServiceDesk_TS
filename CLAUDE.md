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
- Tailwind CSS v4 (`@tailwindcss/vite`)
- shadcn/ui components (Radix), Lucide icons, Sonner toasts
- Inter font, bundled through npm (no external font service)

UI rules:

- Light and dark mode are both supported. Colours are tokens in `src/index.css`, each with a value for both themes; do not hard-code colours.
- Palette: white base with orange as the brand colour; red for Critical and errors, green for Resolved and success, amber for High and Pending, slate for neutrals and Low and Medium priority.
- Status and priority always show a text label, never colour alone.
- The product name is "Service Desk". The logo appears on the two login screens only.
- All pages use Tailwind and shadcn. There are no per-page CSS files; do not add any. `src/index.css` holds only the Tailwind setup and colour tokens.
- Give every heading, button, input and link a class or use the shadcn component; unstyled elements get no default styling.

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
│   │   ├── versions/                Alembic migrations (9); never edit applied ones
│   │   ├── env.py
│   │   ├── README
│   │   └── script.py.mako
│   ├── src/backend/__init__.py      unused `uv init` scaffolding (not part of the app)
│   │
│   ├── tests/                       pytest tests, test_security_*.py
│   ├── pytest.ini                   Settings for pytest
│   │
│   ├── main.py                      FastAPI app, router registration, health endpoints
│   ├── database.py                  engine, session factory, get_db dependency
│   ├── models.py                    SQLAlchemy models (12 tables)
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
│   ├── employee_auth.py             /api/employee/auth: login, logout, me, change password, employee session check, rate limit
│   ├── employee_portal.py           /api/employee: tickets, comments, attachments (employee session required)
│   ├── admin_employees.py           /api/admin/employees: list, create, bulk import (CSV), rename, activate/deactivate, reset password
│   │
│   ├── create_admin.py              command line: create an administrator
│   ├── seed_reference_data.py       command line: add the Administrator role and default categories to an empty database
│   ├── reset_admin_password.py      command line: reset a password (signs that admin out)
│   ├── alembic.ini
│   ├── Dockerfile                   backend image (runs migrations, then uvicorn)
│   ├── .dockerignore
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
│   ├── public/                      favicon.png
│   ├── src/
│   │   ├── api/                     client.ts (fetch helper), adminAuth.ts, adminEmployees.ts, adminPortal.ts, employeeAuth.ts, employeePortal.ts
│   │   ├── components/              reusable parts (see below)
│   │   │   └── ui/                  shadcn components (added with the shadcn CLI)
│   │   ├── lib/                     utils.ts (class name helper)
│   │   ├── pages/                   one file per page
│   │   ├── types/                   admin.ts, employee.ts, ticket.ts
│   │   ├── assets/                  logo images (light and dark)
│   │   ├── App.tsx                  routes
│   │   ├── adminContext.ts          admin session context and useAdmin hook
│   │   ├── employeeContext.ts       employee session context and useEmployee hook
│   │   ├── dayUtils.ts              date helpers
│   │   ├── format.ts                date, file size and duration formatting
│   │   ├── reportDates.ts           report date range presets
│   │   ├── ticketOptions.ts         status and priority lists
│   │   ├── ThemeProvider.tsx        light and dark mode
│   │   ├── themeContext.ts          theme context and useTheme hook
│   │   ├── index.css                Tailwind setup and colour tokens
│   │   └── main.tsx
│   ├── index.html                   sets the theme before React loads
│   ├── components.json              shadcn settings
│   ├── vite.config.ts               dev server proxy: /api → http://127.0.0.1:8000
│   ├── Dockerfile                   builds the frontend and serves it with Nginx
│   ├── nginx.conf                   Nginx: static files, /api proxy, 11m upload limit, login rate limit
│   ├── .dockerignore
│   ├── package.json
│   ├── package-lock.json
│   ├── eslint.config.js
│   ├── tsconfig.json, tsconfig.app.json, tsconfig.node.json
│   ├── .gitignore
│   └── README.md
│
├── backup.sh, restore.sh            Backup & Restore scripts Linux
├── backup.ps1, restore.ps1          Backup & Restore scripts Windows
├── docker-compose.yml               PostgreSQL service (development)
├── docker-compose.deploy.yml        test and production stack: PostgreSQL, backend, Nginx
├── .env.example                     template for .env on the test or production server
├── .env                             Docker Compose variables (not committed)
├── .gitignore
└── CLAUDE.md
```

Frontend components (`frontend/src/components/`):

- `AdminLayout` — admin shell: session check, sidebar (slide-out menu on small screens), top bar, log out.
- `EmployeeLayout` — employee shell: loads the employee session, navigation, change password, log out. Redirects to `/` when there is no session.
- `AdminTicketControls`, `AdminTicketComments`, `AdminTicketAttachments` — parts of the admin ticket page.
- `TicketComments`, `TicketAttachments` — parts of the employee ticket page.
- `DashboardStatistics`, `DailyChart`, `BarList` — dashboard statistics (daily chart uses shadcn charts (Recharts); bar lists use Tailwind).
- `LoginShell` — shared frame of the two login screens.
- `ProductName`, `BrandLogo`, `ThemeToggle` — product name, logo and theme switch.
- `StatusBadge`, `PriorityBadge`, `PageHeader`, `EmptyState`, `LoadingState`, `ErrorState`, `SuccessNotice` — shared UI parts.
- `NativeSelect` (styled browser dropdown), `SectionCard` (titled card), `StatCard` (number with label, optional link) — shared form and layout parts.

Application routes:

| Route | Page |
| --- | --- |
| `/` | Employee login (Employee ID and password) |
| `/portal/account/password` | Employee: change my password (current password required) |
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
| `/admin/employees` | Employee management: create, bulk import, rename, password reset, activate/deactivate |
| `/admin/audit` | Audit log viewer |
| `/admin/account/password` | Change my password |

Do not reorganize the existing project structure without approval.

---

## 4. Application Portals

The application has two separate portals.

### 4.1 Employee Portal

Default route:

`/`

Employee login requires:

- Employee ID
- Password

Employees can:

- Log in with Employee ID and password.
- Submit new IT support tickets.
- View their previously submitted tickets.
- View ticket status and priority.
- Add comments to their tickets.
- Upload supporting attachments.
- View ticket history where appropriate.
- Change their own password (current password required).

#### Employee Account Rules

- Employee accounts are created by administrators only, in the admin portal (`/admin/employees`) or by bulk import. Employee records are no longer created when a ticket is submitted.
- Employee ID is the unique employee identifier and is the login name. Ticket ownership is always by Employee ID.
- Employee Name is descriptive information. It is entered by an administrator, and an administrator can correct it (audited as `employee_name_corrected`).
- Employee records are never created or overwritten by a name mismatch. Do not silently overwrite an employee name.
- Each employee has a password (8 to 128 characters, Argon2id hashed). Passwords are never stored in plaintext or logged.
- An administrator sets the initial password and can reset it without the employee's current password. Forced password change at next login is not used.
- An employee changes their own password only while logged in, and must enter the current password. There is no self-service "forgot password" or reset without current password.
- Deactivating an employee blocks login and revokes their sessions. Their tickets, comments and attachments are kept.
- Employees who existed before password login have no password until an administrator sets one; until then they cannot log in.
- Employee sessions are HTTP-only cookies with the same lifetime as administrator sessions (8 hours), are revocable, and are separate from administrator sessions.
- Login uses the same generic error for unknown Employee IDs, wrong passwords and inactive accounts.
- Employee login is rate limited, separately from administrator login.
- Employee write endpoints require the header `X-Requested-With: ServiceDesk`, the same as admin write endpoints.

**Security note:**

Employee login is password based, but the portal is not a verified identity system. Employee passwords are set by administrators and are not linked to a company directory, email or SMS. Do not describe employee identity as externally verified.

Employees can still reach their own tickets from any device where they know the Employee ID and password. Employees and administrators must remain separate account types.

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
- Manage employee accounts: create (single or bulk CSV import), rename, reset passwords, activate and deactivate.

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
- HTTPS is not used for the LAN deployment (decision 2026-12-13: installing a private CA on every PC is not practical). COOKIE_SECURE stays false. Revisit HTTPS if the app is ever exposed beyond the LAN or the company gets a Windows domain.
- Audit logging for security-sensitive operations.

Do not rely on hiding frontend controls as an authorization mechanism.

Employees and administrators must remain separate account types.

Employees have their own passwords (same rules as administrators: Argon2id, 8 to 128 characters). Employee passwords are never shared with administrator accounts, and employee sessions never grant administrator access.

Employee authentication must follow these requirements:

- Argon2id password hashing, 8 to 128 characters, never plaintext.
- Secure HTTP-only employee session cookies, separate from the administrator cookie.
- Session expiration (8 hours), logout and revocation.
- Login rate limiting, counted separately from administrator logins.
- Password change requires the current password.
- Admin reset without the current password; the reset signs the employee out everywhere.
- Backend authorization on every employee endpoint, using the session, never a client-supplied Employee ID.
- Audit logging for every security-sensitive employee operation.

---

## 6. Database Design

PostgreSQL is the primary database.

SQLAlchemy models define the database structure.

Alembic manages database schema migrations.

### Current Database Tables

| Table              | Purpose                 |
| ------------------ | ----------------------- |
| employees          | Employee accounts (ID, name, password hash, active flag) |
| roles              | Administrator roles     |
| admin_users        | Administrator accounts |
| ticket_categories  | Ticket categories       |
| tickets            | Support tickets         |
| ticket_comments    | Ticket conversations    |
| ticket_attachments | Attachment metadata    |
| ticket_history     | Ticket change history   |
| audit_logs         | Administrator activity |
| admin_sessions     | Administrator sessions |
| employee_sessions  | Employee sessions       |
| ticket_number_counters | Per-year ticket number counters |

There are currently 12 application tables.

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
- Employee sessions belong to employees.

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

- Anyone who can reach the employee login with an Employee ID and password. Employee sessions are HTTP-only cookies.
- Employees can delete attachments they uploaded themselves, except on Closed tickets. Deletion removes the file and is recorded in `audit_logs` (`attachment_deleted`).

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
- Employee sign-in: `employee_login_success`, `employee_login_failed`, `employee_login_rate_limited`, `employee_logout`
- Employee accounts: `employee_created`, `employee_imported`, `employee_name_corrected`, `employee_password_reset`, `employee_password_changed`, `employee_password_change_failed`, `employee_activated`, `employee_deactivated`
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
## 10.1 Test and Production server (Docker Compose)

Runs PostgreSQL, the backend and Nginx (which serves the built frontend and passes `/api/` to the backend). Only Nginx is reachable from outside; PostgreSQL and the backend are not published. 

The test environment is an Ubuntu 26.04 VM (x86_64, Docker and Docker Compose installed), reached over plain HTTP on the local network.

First-time setup, from the project root on the server:

1. Clone git repo, then change to root directory .
``` bash
git clone <repo-url> serviceDesk_TS

cd serviceDesk_TS
```

2. Setup .env file
```bash
cp .env.example .env
``` 
- Edit `.env`: set `POSTGRES_PASSWORD` (letters and digits only).
- Keep `COMPOSE_FILE=docker-compose.deploy.yml` so plain `docker compose` uses the deployment file. 
- Do not put that line in the `.env` on the development Mac.

3. Build Docker images and start containers.
```bash
docker compose up -d --build
# then check status
docker compose ps
```
- All three services should become `healthy`. 
- The backend applies the Alembic migrations on every start (`alembic upgrade head`).

4. Add Administrator role and the 8 default categories.
```bash
docker compose exec backend python seed_reference_data.py
```
- Run once on a fresh database, it is safe to repeat and never changes existing data.

5. Create the first administrator.
```bash
docker compose exec backend python create_admin.py
```

6. Open `http://<server address>` in a browser (`hostname -I` shows the address).


__Daily use:__

- Start and stop: 
```bash
docker compose up -d

docker compose down
```
 `docker compose down -v` deletes the database and the uploaded files, so never use `-v` unintentionally.
- Status and Logs:
 ```bash
 docker compose ps 
 
 docker compose logs backend --tail 50
 ```
- Update to a new version:
 ```bash
 git pull
 #then 
 docker compose up -d --build 
 ```
- Administrator password reset: 
```bash
docker compose exec backend python reset_admin_password.py
```

- Data lives in two Docker volumes, `pg_data` (database) and `attachments` (uploaded files). Back up both.

Notes:

- Nginx overwrites `X-Forwarded-For` with the real client address; login rate limiting depends on it. Keep the backend port unpublished.
- Nginx also limits sign-in requests (30 per minute per address) and uploads (`client_max_body_size 11m`).
- If downloads from pypi.org are very slow, set `PYPI_INDEX_URL` in `.env` to a nearer mirror (for example `https://pypi.tuna.tsinghua.edu.cn/simple`). Package versions and hashes still come from `uv.lock`.
- If package downloads hang on a VM, a broken IPv6 route can be the cause. Turn IPv6 off on the VM (`net.ipv6.conf.all.disable_ipv6=1` in `/etc/sysctl.d/`).
- HTTP only for now. For HTTPS set `COOKIE_SECURE=true` and add a certificate to Nginx.

### 10.2 Installation on Windows 10 (Docker Desktop)

Tested on a Windows 10 machine with Docker Desktop (WSL 2 option) and the same `docker-compose.deploy.yml` as on Ubuntu. Use it for testing; keep production on Linux (Docker does not support Windows Server editions).

**Mandatory prerequisites**

1. **Windows 10 64-bit, version 22H2 (build 19045).** Docker's install page lists the Pro, Enterprise and Education editions for Windows 10 (Home is not listed). Check with `winver`.
2. **Hardware virtualization enabled in the BIOS/UEFI**, and at least 8 GB of RAM.
3. **Git for Windows**, to clone the repository.
4. **Docker Desktop, installed with the WSL 2 option** (Linux containers).
- WSL version 2.1.5 or later (`wsl --version`); the installer turns on the WSL 2 Windows feature.
- You do not need to install Ubuntu or any other Linux distribution. Docker Desktop creates its own hidden `docker-desktop` environment; `wsl --list` shows only that.
- Restart Windows when the installer asks, then start Docker Desktop and wait until it says it is running. Docker commands do not work until then.
5. **Licence:** Docker Desktop is free for personal use and for companies with fewer than 250 employees and under USD 10 million annual revenue. Larger companies need a paid subscription.

Reference: Docker's "Install Docker Desktop on Windows" page, https://docs.docker.com/desktop/setup/install/windows-install/

**First-time setup, in PowerShell**

1. Check the tools:
```powershell
docker version
docker compose version
wsl --list
```

2. Stop Git from changing line endings (do this before cloning; Windows line endings can break `.env` values and config files):
```powershell
git config --global core.autocrlf input
```

3. Clone the repository and change to the project root:
```powershell
git clone https://github.com/Suryaeshwaran/ServiceDesk_TS.git ServiceDesk
cd ServiceDesk
```

4. Create and edit `.env`:
```powershell
copy .env.example .env
notepad .env
```
- Set `POSTGRES_PASSWORD` (letters and digits only). Keep the `COMPOSE_FILE=docker-compose.deploy.yml` line.
- If port 80 is already used (IIS and other Windows services often use it), set `HTTP_PORT=8080`.
- If package downloads are very slow, set `PYPI_INDEX_URL` to a nearer mirror (see the notes in 10.1).
- Make sure the file is saved as `.env`, not `.env.txt`.

5. Build and start (the first build takes a few minutes), then check that all three services become `healthy`:
```powershell
docker compose up -d --build
docker compose ps
```

6. Add the Administrator role and default categories, then create the first administrator:
```powershell
docker compose exec backend python seed_reference_data.py
docker compose exec backend python create_admin.py
```

7. Open `http://localhost` (or `http://localhost:8080` if you changed `HTTP_PORT`).
   - From another PC, use `http://<this PC's IP address>:<port>` (`ipconfig` shows the address) and allow that port in Windows Firewall.

**Daily use** is the same as on Ubuntu (section 10.1): `docker compose up -d`, `docker compose down`, `docker compose ps`, `docker compose logs backend --tail 50`, and `git pull` followed by `docker compose up -d --build` to update. Docker Desktop must be running. Never use `docker compose down -v` unintentionally; it deletes the database and the uploaded files.

Not tested: the Hyper-V backend of Docker Desktop (the alternative to WSL 2, Pro and Enterprise only).

### 10.3 Backup and restore

Scripts in the project root:

| Script | Platform | Use |
| --- | --- | --- |
| `backup.sh`, `restore.sh` | Ubuntu (production-like) | real backups and restores |
| `backup.ps1`, `restore.ps1` | Windows 10 + Docker Desktop | testing only |

**What is backed up** (one pair of files per run, timestamped):

- Database: `db-<timestamp>.dump` (PostgreSQL custom format, checked after writing).
- Attachments: `attachments-<timestamp>.tar.gz` (the `attachments` Docker volume).
- `.env` is not included. Keep a copy somewhere safe by hand; without it the stack cannot be rebuilt.

**Where:** Ubuntu `~/servicedesk-backups` (folder `700`, files `600`). Windows `C:\servicedesk-backups`.
**Retention:** 14 days (older files are deleted at the end of each backup).
**Schedule (Ubuntu):** cron, every day at 14:00, VM timezone `Asia/Kolkata`. Log: `~/servicedesk-backups/backup.log`.
**Off-site copy:** not decided yet. When it is, add one line after the backup (for example `rsync -a ~/servicedesk-backups/ user@host:/path/`).

Run a backup by hand:

```bash
./backup.sh                                                    # Ubuntu
powershell -ExecutionPolicy Bypass -File .\backup.ps1          # Windows
```

Restore (this REPLACES the database and the attachments; type `RESTORE` to confirm):

```bash
./restore.sh latest                                            # Ubuntu
./restore.sh <db-file.dump> <attachments-file.tar.gz>
powershell -ExecutionPolicy Bypass -File .\restore.ps1 -Latest # Windows
```
To Restore selected file from backup:
```bash
# Ubuntu
./restore.sh ~/servicedesk-backups/db-<stamp>.dump ~/servicedesk-backups/attachments-<stamp>.tar.gz     

# Windows
powershell -ExecutionPolicy Bypass -File .\restore.ps1 -Db C:\servicedesk-backups\db-<stamp>.dump -Files C:\servicedesk-backups\attachments-<stamp>.tar.gz                                                       
```

Notes:

- Each restore first takes a safety copy of the current state (files starting with `prerestore-`).
- After a restore, check: admin login, an old ticket, an old attachment, an employee login.
- Backups restore across platforms: Ubuntu to Windows and Windows to Ubuntu were both tested.
- Test a restore once a month and write the date here: last restore test 2026-12-13.
- Backups contain password hashes, tickets and uploads; keep them private and encrypt any off-site copy.
- Never use `docker compose down -v` (it deletes the database and the uploaded files).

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
- A DataError handler in main.py turns database data errors (for example a NUL character in text) into a 422 response.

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

- [x] Employee identification (superseded by password login below; kept for history).
    - The ID-only identification flow with name confirmation was replaced by Employee Password Login.
- [x] Ticket submission.    
    - Ticket numbers use the format `TKT-<year>-<6-digit number>` (for example `TKT-2026-000123`). The number restarts at 1 each year and is taken atomically from `ticket_number_counters` inside the ticket-creation transaction. The year follows the `APP_TIMEZONE` setting.
- [x] Employee record creation.
    - Superseded: employee records are no longer created on ticket submission. Administrators create employees (see Employee Password Login).
- [x] Employee ticket listing.
- [x] Ticket details.
    - When Phase 4 builds admin status and priority changes, history entries for them must use field_name of status and priority to show up here.
- [x] Ticket comments.
    - Comments by an employee are written under their logged-in account only.
- [x] Attachment upload.
    - Limits: 10 MB per file and 5 files per ticket; PNG, JPG, PDF, TXT, LOG, CSV, DOCX and XLSX only. File type is verified from the file contents. Files are stored under random names in `ATTACHMENT_DIR` (default `backend/storage/attachments`, not committed) and served only through the owner-checked download endpoint as forced downloads. No virus scanning.
    - Employees can upload to and download from their own tickets only, after logging in.
    - Employees can delete their own attached files as needed, except when the ticket is closed.
    - Admins can download, upload and delete any attachment, even on closed tickets; admin uploads and deletes are recorded in `audit_logs`. Admin uploads are not capped, and the 5-file limit counts only the employee's own uploads.

### Phase 3A — Employee Password Login (complete)

- [x] Step 1: Database.
    - Migration `9394d6707dc6`: `employees` gains `password_hash` (nullable), `password_changed_at`, `last_login_at` and `is_active` (default true). New `employee_sessions` table mirrors `admin_sessions`.
    - Existing employees have no password until an administrator sets one.
- [x] Employee accounts created by administrators (single form and CSV bulk import; see Step 3 and Step 6).
    - Employee ID: 3 to 50 letters, digits, dots, hyphens, underscores; unique ignoring case; stored upper-case.
    - Name required (1 to 150 characters). Password 8 to 128 characters.
    - Bulk import: a CSV with columns `employee_id,full_name,password`. The whole file is validated first; any invalid row or duplicate rejects the import with row numbers, and nothing is saved. The file is not stored, and passwords are never logged or shown again.
    - Each created employee is audited (`employee_created`, or one `employee_imported` record with the count for bulk import).
- [x] Step 2: Employee login backend (`employee_auth.py`).
    - `POST /api/employee/auth/login`, `GET /me`, `POST /logout`, `POST /change-password` (current password required; other sessions revoked; 5 wrong attempts in 15 minutes locks further attempts).
    - Session cookie `sd_employee_session`: HTTP-only, 8 hours, revocable. Write requests need `X-Requested-With: ServiceDesk`.
    - Login failures (unknown ID, wrong password, no password set, inactive) return the same message. Rate limited separately from admins (`employee_login_failed`).
- [x] Step 3: Admin employee management backend (`admin_employees.py`).
    - `GET /api/admin/employees` (search by ID or name, ticket count, `has_password`; never the hash), `POST` (create), `POST /import` (CSV bulk), `PATCH /{id}` (rename, audited as `employee_name_corrected`), `POST /{id}/reset-password` (no current password; revokes the employee's sessions), `POST /{id}/deactivate` and `/activate` (deactivate revokes sessions; tickets kept).
    - CSV import: columns `employee_id,full_name,password`; header row optional. Whole file validated first; any error saves nothing and reports row numbers. `dry_run=true` only checks. Limits: 1 MB, 1,000 rows. Duplicate IDs in the file and existing IDs are reported. Errors never echo passwords; one `employee_imported` audit record holds the count.
    - All endpoints require the Administrator role and `X-Requested-With: ServiceDesk` on writes.
    - `revoke_employee_sessions()` is now public in `employee_auth.py`.
    - Frontend page `/admin/employees` is Step 6.
- [x] Admin password reset for employees (no current password; revokes the employee's sessions). See Step 3.
- [x] Admin edit of employee name (audited as `employee_name_corrected` with old and new name). See Step 3.
- [x] Admin activate and deactivate employees (blocks login, revokes sessions, keeps tickets). See Step 3.
- [x] Step 4: Employee portal backend uses the session (`employee_portal.py`).
    - Every `/api/employee` ticket route now takes the employee from `get_current_employee` (session cookie). The `X-Employee-ID` header is no longer read, so a client cannot choose whose tickets to see.
    - Removed: `POST /identify`, `POST /correct-name`, and the name-confirmation logic.
    - `POST /tickets` no longer accepts `employee_id` or `full_name`; the ticket belongs to the logged-in employee. Employee records are never created by ticket submission (`get_or_create_employee` removed).
    - Employee write endpoints need `X-Requested-With: ServiceDesk`.
- [x] Step 5: Employee frontend uses password login and the server session.
    - `/` is the employee login page (Employee ID and password). The first-login name form, confirm step and keep-or-update step were removed.
    - `EmployeeLayout` loads `/api/employee/auth/me` once and guards every `/portal` page. A 401 at any point sends the employee to `/`.
    - `sessionStorage` identity (`employeeIdentity.ts`) is removed. Ticket, comment and attachment calls send no employee ID; they rely on the session cookie.
    - `/portal/account/password`: change password (current password required; other sessions are signed out).
    - Removed `EmployeeIdentifyPage.tsx` and `employeeIdentity.ts`. Added `EmployeeLoginPage.tsx`, `EmployeeChangePasswordPage.tsx`, `EmployeeLayout.tsx`, `api/employeeAuth.ts`, `employeeContext.ts`.
- [x] Step 6: `/admin/employees` admin page.
    - Search by Employee ID or name; add one employee; CSV import with a check step (nothing saved) and a save step, enabled only when the check has no errors; rename; reset password (no current password needed); activate and deactivate.
    - Added `api/adminEmployees.ts`, `pages/AdminEmployeesPage.tsx`, a nav link "Employees" in `AdminLayout`, and the route `/admin/employees`.
- [x] Step 7: Audit viewer and documentation.
    - The audit viewer needs no code change: its action and entity filters are read from the database, so the employee actions appear automatically. Every action in the list above is written by the code.
    - `backend/README.md` written: setup, run, configuration, account and sign-in rules, CSV import, CSRF, command-line tools, migrations, audit and file map.
    - Phase 3A is complete. Automated tests are still open under Phase 6.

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
  - Each administrator changes their own password at `/admin/account/password` (needs the current password; signs out their other sessions; 5 wrong attempts in 15 minutes locks further attempts). Every change is recorded in `audit_logs`; passwords are never stored in plaintext or logged.
  - `create_admin.py` and `reset_admin_password.py` stay as the recovery route if nobody can sign in.

- [x] Dashboard statistics.
  - Below the count cards on the admin dashboard: a period selector (7, 30 or 90 days, kept in the address bar), tickets created and resolved per day, tickets by category (created in the period and active now), active tickets per administrator, average time to resolve, and the five oldest active tickets. Days follow `APP_TIMEZONE`. "Resolved" counts tickets that are currently Resolved or Closed, on the day they were resolved. The daily chart uses shadcn charts (Recharts), loaded with the dashboard.
- [x] Reports.
  - Page at `/admin/reports` with a shared date range (presets for the last 7, 30 and 90 days, this month and last month, or custom; at most 366 days; whole days in the company timezone, `APP_TIMEZONE`; end date included).
  - Summary: tickets by category, priority and status (created, resolved, active now, average time to resolve), and administrator workload (credited to the current assignee). Both have a CSV download.
  - Ticket export: CSV of tickets created in the range, filtered like the ticket list; optional description and resolution notes; at most 10,000 rows (`EXPORT_MAX_ROWS`); UTF-8 with a byte-order mark; text cells starting with `=`, `+`, `-`, `@`, tab or carriage return get a leading apostrophe to stop spreadsheet formulas. Every CSV download is recorded in `audit_logs` (`report_exported`).

### Phase 6 — Testing and Deployment

#### Checklist:

- [x] Nginx client_max_body_size 11m; for /api/. Without it the backend still receives oversized uploads before rejecting them.
    - Set in `frontend/nginx.conf`. Tested: 413 on the Ubuntu VM.
- [x] Back up ATTACHMENT_DIR, and keep it on a Docker volume.
    - Done: uploads are on the `attachments` Docker volume. Backed up by backup.sh / backup.ps1 (see 10.3).
- [x] Backend tests: 673 passing (uv run pytest).
- [x] Frontend tests: 481 passing (npm test).
- [x] Security testing.
    - Accepted risks: plain HTTP on the LAN, no virus scanning.(see SECURITY_TESTING.md)
- [x] Database backup and restore.
    - Tested on Ubuntu, on Windows, and across both (see 10.3). Nightly cron at 14:00 on Ubuntu. Off-site copy not decided.
- [x] Docker deployment.
    - Test environment on an Ubuntu VM tested: `docker-compose.deploy.yml` (PostgreSQL, backend, Nginx), login, tickets, attachments and a backend restart all work. See Development Commands (10.1) for the setup steps. Also tested on Windows 10 with Docker Desktop (WSL 2), see 10.2. Production is still open.
- [x] Nginx reverse proxy.
    - Reviewed: headers, rate limits, web restarts with the backend.
- [ ] HTTPS configuration.
    - Not used (decision 2026-12-13)
- [ ] Set COOKIE_SECURE=true in production, and set APP_TIMEZONE for the company's real timezone.
    - COOKIE_SECURE and APP_TIMEZONE: write "COOKIE_SECURE stays false (plain HTTP, see section 5). APP_TIMEZONE is Asia/Kolkata."
- [ ] Linux server setup.
- [ ] Production deployment.
- [ ] Post-deployment checks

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
