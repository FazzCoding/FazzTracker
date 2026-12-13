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
│       └── 0003_habit_rules_and_timezone.py
├── app/
│   ├── config.py
│   ├── database.py
│   ├── main.py
│   ├── models.py
│   ├── schemas.py
│   ├── routers/
│   │   ├── auth.py
│   │   ├── calendar.py
│   │   ├── export.py
│   │   └── habits.py
│   └── services/
│       ├── analytics.py
│       ├── guest_seed.py
│       ├── security.py
│       └── timezone_utils.py
├── static/
│   ├── index.html
│   ├── css/
│   │   ├── tokens.css
│   │   └── styles.css
│   └── js/
│       ├── api.js
│       ├── app.js
│       ├── state.js
│       └── views/
│           ├── authView.js
│           ├── dayView.js
│           ├── monthView.js
│           └── yearView.js
├── .env.example
├── .gitignore
├── alembic.ini
├── PRD.md
├── README.md
└── requirements.txt
```

## Setup & Running Locally

From the workspace root (`D:\ALL CODE`), activate `.venv` and configure your environment inside `Personal/FazzTracker`:

```powershell
.\.venv\Scripts\Activate.ps1
Set-Location Personal\FazzTracker
pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `.env` to set your `DATABASE_URL` (Neon PostgreSQL or local SQLite) and a strong `JWT_SECRET_KEY`.

Run Alembic database migrations and start the development server:

```powershell
alembic upgrade head
uvicorn app.main:app --reload
```

Open `http://127.0.0.1:8000` in a browser. OpenAPI documentation is available at `http://127.0.0.1:8000/docs`.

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

### Authentication & Profile
- `POST /api/auth/register` — Register with name, email, and password (8–72 chars); returns JWT + profile.
- `POST /api/auth/login` — Authenticate with email and password; returns JWT + profile.
- `POST /api/auth/guest` — Sign into the demo account (`demo@fazztracker.app`) with auto-seeded sample habits and logs.
- `GET /api/auth/me` — Fetch the authenticated user profile (`id`, `email`, `name`, `auth_provider`, `theme`, `timezone`).
- `PATCH /api/auth/preferences` — Update authenticated user `name`, `theme` (6 preset keys), and/or IANA `timezone`.

### Habits, Calendar & Export (Bearer JWT Protected)
- `GET /api/habits` — List active habits (`?include_archived=true` also returns archived habits).
- `POST /api/habits`, `PATCH /api/habits/{id}` — Create or update habit `name`, `category`, and `schedule_days` (`0=Mon`..`6=Sun`).
- `POST /api/habits/{id}/archive` & `POST /api/habits/{id}/unarchive` — Non-destructively archive or restore a habit while preserving historical progress.
- `DELETE /api/habits/{id}` — Permanently delete a habit and its logs.
- `POST /api/habits/presets` — Seed non-duplicate starter presets (`daily_essentials`, `student_focus`, `wellness`).
- `GET /api/calendar/year/{year}` — Yearly completion %, monthly percentages (1–12), and daily completion statuses based on scheduled habits.
- `GET /api/calendar/month/{year}/{month}` — Monthly completion %, schedule-aware current/longest streak (rest days do not break streaks), and daily summaries.
- `GET /api/calendar/week/{date_str}` — 7-day Sunday–Saturday habit matrix with scheduled day mask, `due` ratio, `%`, and weekly progress.
- `GET /api/calendar/day/{date_str}` — Daily habit checklist separating scheduled habits from rest-day habits.
- `PUT /api/logs` — Upsert a daily habit log `(habit_id, log_date)`. Completion state changes are locked strictly to today in the user's timezone (`403` on past/future dates), while `note` and `doc_link` remain editable on any date.
- `GET /api/export/csv` — Export authenticated user's habit logs as UTF-8 BOM CSV (`date,habit_name,category,completed,note,doc_link`) with optional `start_date` and `end_date` (`YYYY-MM-DD`) filters and formula-injection sanitization.
