# FazzTracker

Full-stack daily habit tracker built with FastAPI, SQLAlchemy 2.x, Alembic, Neon PostgreSQL (with SQLite local fallback), and a zero-build Vanilla HTML5/CSS3/ES Modules frontend inspired by iOS Calendar.

## Tech Stack

- **Backend:** Python, FastAPI, SQLAlchemy 2.x, Alembic, Pydantic v2, Uvicorn, `psycopg[binary]`, `bcrypt`, `PyJWT`, `tzdata`.
- **Database:** Neon Serverless PostgreSQL via `DATABASE_URL` (falls back to local SQLite `fazztracker.db` when unset).
- **Frontend:** Vanilla HTML5, CSS3 custom properties (`tokens.css`, `styles.css`), ES Modules (`static/`).

## Curated Theme Presets

Users can switch between 6 full-palette themes inside **Account & Settings**, persisted per account (`PATCH /api/auth/preferences`) and cached in `localStorage` for zero-flash page loads:

- `ios_dark` (**iOS Dark**, default) — OLED black canvas (`#000000`), `#1C1C1E` cards, `#FF453A` accent.
- `clean_paper` (**Clean Paper**) — Crisp light canvas (`#F2F2F7`), `#FFFFFF` cards, `#FF3B30` accent.
- `midnight_ocean` (**Midnight Ocean**) — Deep navy canvas (`#08101D`), `#101C30` cards, `#38BDF8` accent.
- `matcha_forest` (**Matcha Forest**) — Deep pine canvas (`#0B1410`), `#13221B` cards, `#34D399` accent.
- `espresso_warm` (**Espresso Warm**) — Roast canvas (`#14100D`), `#211A15` cards, `#F59E0B` accent.
- `nordic_sand` (**Nordic Sand**) — Warm alabaster canvas (`#F5F0E6`), `#FFFDF8` cards, `#D96B38` accent.

## Project Structure

```text
Personal/FazzTracker/
├── alembic/
│   ├── env.py
│   └── versions/
│       ├── 0001_phase1_baseline.py
│       ├── 0002_add_user_theme.py
│       ├── 0003_habit_rules_and_timezone.py
│       ├── 0004_add_user_is_admin.py
│       └── 0005_routines_counters_skips_checkins.py
├── app/
│   ├── config.py
│   ├── database.py
│   ├── main.py
│   ├── models.py
│   ├── schemas.py
│   ├── routers/
│   │   ├── admin.py
│   │   ├── auth.py
│   │   ├── calendar.py
│   │   ├── export.py
│   │   ├── habits.py
│   │   └── insights.py
│   └── services/
│       ├── admin_seed.py
│       ├── analytics.py
│       ├── guest_seed.py
│       ├── security.py
│       └── timezone_utils.py
├── static/
│   ├── index.html
│   ├── manifest.json
│   ├── sw.js
│   ├── icons/
│   │   ├── favicon.svg
│   │   ├── icon-192.png
│   │   └── icon-512.png
│   ├── css/
│   │   ├── tokens.css
│   │   └── styles.css
│   └── js/
│       ├── api.js
│       ├── app.js
│       ├── demoSandbox.js
│       ├── focusTimer.js
│       ├── state.js
│       └── views/
│           ├── authView.js
│           ├── dayView.js
│           ├── insightsView.js
│           ├── monthView.js
│           └── yearView.js
├── tests/
│   ├── conftest.py
│   ├── test_analytics.py
│   ├── test_auth_and_security.py
│   └── test_habits_and_calendar.py
├── .env.example
├── .gitignore
├── alembic.ini
├── PRD.md
├── README.md
├── requirements.txt
└── requirements-dev.txt
```

## Workspace Layout & Core Capabilities

- **Unified Responsive App Shell:** Fixed left navigation sidebar on desktop (`>= 1024px`) paired with a sticky right **Today at a Glance** panel on wide viewports (`>= 1280px`) during Year and Monthly views, collapsing cleanly into a mobile top header and touch-friendly bottom navigation bar (`< 1024px`).
- **Routine Groups & Custom Ordering:** Habits organize into `morning`, `afternoon`, `evening`, and `anytime` groups with per-routine ordering (`PATCH /api/habits/reorder`).
- **Checkbox & Quantitative Counter Habits:** Supports binary habits (`target_value = 1`) and incremental counter habits (`target_value > 1` with custom `target_unit`, e.g. `8 gelas` or `10 halaman`) that mark complete automatically once `progress_value >= target_value`.
- **Honest Excused Skip (Streak Freeze):** Regular accounts can mark excused skips (`is_skipped = true`) on up to **2 distinct calendar dates per month**. Skipped entries preserve streaks without counting as completed or inflating completion rates.
- **Daily Mood & Energy Check-in:** 1-to-5 mood and energy reflection widget synced live between **Today at a Glance** and the **Today** checklist.
- **Category Filter & Built-in Focus Timer:** Horizontally scrollable category filter pills on Today and Weekly Matrix views, plus a persistent floating countdown timer per due habit with optional Web Audio completion chime and 1-tap check-off.
- **Insights & Statistics (`GET /api/insights`):** Monthly overview KPIs (current/longest streak, monthly completion rate, total completions, best weekday, and average mood/energy), trailing 90-day weekday productivity bar chart (`Mon`–`Sun`), per-habit monthly consistency breakdown, and an interactive 12-week (84-day) habit heatmap — with full live parity in Demo Sandbox mode.
- **PWA Home Screen Installability:** Ships with `static/manifest.json`, custom calendar-check icons (`favicon.svg`, `icon-192.png`, `icon-512.png`), dynamic `<meta name="theme-color">` synced across all 6 themes, and a lightweight network-first service worker (`static/sw.js`) that caches static shell assets while strictly bypassing `/api/*` requests.

## Setup & Running Locally

From the workspace root (`D:\ALL CODE`), activate `.venv` and configure your environment inside `Personal/FazzTracker`:

```powershell
.\.venv\Scripts\Activate.ps1
Set-Location Personal\FazzTracker
pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `.env` to set your `DATABASE_URL` (Neon PostgreSQL or local SQLite) and a strong `JWT_SECRET_KEY`. Optionally configure `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` to bootstrap or promote an Admin account on server startup.

Run Alembic database migrations and start the development server:

```powershell
alembic upgrade head
uvicorn app.main:app --reload
```

Open `http://127.0.0.1:8000` in a browser. OpenAPI documentation is available at `http://127.0.0.1:8000/docs`.

## Running Automated Tests (`pytest`)

Install development test dependencies (`requirements-dev.txt`) and run the isolated `pytest` suite (backed by a temporary SQLite database, never touching Neon PostgreSQL):

```powershell
Set-Location Personal\FazzTracker
pip install -r requirements-dev.txt
pytest -v
```

## Alembic Commands

```powershell
# Apply all pending migrations
alembic upgrade head

# Inspect current database revision
alembic current

# Generate a new migration after editing app/models.py
alembic revision --autogenerate -m "describe_change"
```

## API Overview

### Authentication, Demo Sandbox & Profile
- `POST /api/auth/register` — Register with name, email, and password (8–72 chars); returns JWT + profile (`is_demo=false`, `is_admin=false`).
- `POST /api/auth/login` — Authenticate with email and password; returns JWT + profile.
- `POST /api/auth/guest` — Sign into the **Unrestricted Demo Sandbox** (`demo@fazztracker.app`, `is_demo=true`, `is_admin=false`). All habit, routine, reorder, counter, excused skip, daily check-in, schedule, archive, theme, and CSV export interactions run strictly in volatile browser JS memory (`static/js/demoSandbox.js`) with date locks lifted across past, present, future, and rest days, and reset to the seeded state on page reload or logout.
- `GET /api/auth/demo-snapshot` — Read-only snapshot of the seeded demo profile, habits, logs, and daily check-ins (accessible only to the authenticated demo account) used to hydrate the in-memory frontend sandbox.
- `GET /api/auth/me` — Fetch the authenticated user profile (`id`, `email`, `name`, `auth_provider`, `theme`, `timezone`, `is_admin`, `is_demo`).
- `PATCH /api/auth/preferences` — Update authenticated user `name`, `theme` (6 preset keys), and/or IANA `timezone` (`403` for the demo account so server data stays immutable).

### Admin Console (Admin Bearer JWT Required)
- `GET /api/admin/users` — List registered users with role flags, join timestamps, habit counts, and log counts (`403` for non-admins).
- `DELETE /api/admin/users/{user_id}` — Delete a non-admin user and cascade their habits and logs (self-deletion and admin deletion are blocked).
- `POST /api/admin/reset-guest` — Wipe and freshly re-seed the `demo@fazztracker.app` guest account on demand.

### Habits, Check-ins, Calendar & Export (Bearer JWT Protected)
> Server-side mutating routes (`POST`/`PATCH`/`DELETE /api/habits*`, `PUT /api/logs`, `PUT /api/checkins/*`, `PATCH /api/auth/preferences`) enforce a strict no-persistence guard for `demo@fazztracker.app` (`403 Forbidden`), ensuring shared demo data in PostgreSQL cannot be modified even via direct API calls.

- `GET /api/habits` — List active habits ordered by `(routine_group, sort_order, id)` (`?include_archived=true` also returns archived habits).
- `POST /api/habits`, `PATCH /api/habits/{id}` — Create or update habit `name`, `category`, `routine_group` (`morning` | `afternoon` | `evening` | `anytime`), `sort_order`, `target_value` (`1..999`), `target_unit`, and `schedule_days` (`0=Mon`..`6=Sun`).
- `PATCH /api/habits/reorder` — Persist updated `sort_order` positions across user habits.
- `POST /api/habits/{id}/archive` & `POST /api/habits/{id}/unarchive` — Non-destructively archive or restore a habit while preserving historical progress.
- `DELETE /api/habits/{id}` — Permanently delete a habit and its logs.
- `POST /api/habits/presets` — Seed non-duplicate starter presets (`daily_essentials`, `student_focus`, `wellness`).
- `GET /api/calendar/year/{year}` — Yearly completion %, monthly percentages (1–12), and daily completion statuses based on scheduled habits.
- `GET /api/calendar/month/{year}/{month}` — Monthly completion %, schedule- and skip-aware current/longest streak (rest days and excused skip dates do not break streaks, and skips never inflate completion rates), monthly freeze quota usage, and daily summaries.
- `GET /api/calendar/week/{date_str}` — 7-day Sunday–Saturday habit matrix with scheduled day mask, counter progress values, excused skip flags, daily completion summaries (powering the aligned inline SVG Weekly Area Chart), `done/due` ratios, per-habit percentages, and overall weekly progress.
- `GET /api/calendar/day/{date_str}` — Daily habit checklist grouped by routine, monthly freeze quota usage (`skips_used_month`, `skips_limit_month`), and embedded daily `checkin`.
- `PUT /api/logs` — Upsert a daily habit log `(habit_id, log_date)` supporting `completed`, `progress_value`, `is_skipped` (up to 2 distinct excused dates per month), `note`, and `doc_link`. For regular accounts, `completed`, `progress_value`, and `is_skipped` changes are locked strictly to today in the user's timezone (`403` on past/future dates) while `note` and `doc_link` remain editable on any date. Admin accounts (`is_admin=True`) bypass date locks across past, present, future, and rest days.
- `GET /api/checkins/{date_str}` & `PUT /api/checkins/{date_str}` — Read or upsert daily `mood` (`1..5 | null`) and `energy` (`1..5 | null`) scores (future dates return `403` for regular users; Admin unrestricted).
- `GET /api/insights` — Return user-scoped analytics for an optional `year` and `month` (defaulting to the user's current timezone month): overall streak and completion summary, monthly average mood/energy, trailing 90-day weekday productivity (`Mon`–`Sun`), per-habit monthly breakdown, and 84-day (12-week) mini heatmap data.
- `GET /api/export/csv` — Export authenticated user's habit logs as UTF-8 BOM CSV (`date,habit_name,category,routine_group,completed,is_skipped,progress_value,target_value,target_unit,note,doc_link`) with optional `start_date` and `end_date` (`YYYY-MM-DD`) filters and formula-injection sanitization.
