# PRD — FazzTracker

## 1. Product Overview
**FazzTracker** is a personal, calendar-first full-stack habit tracking web application designed for daily usability across devices and portfolio presentation. Inspired by the clean 3-level drill-down navigation of iOS Calendar (Year → Month → Week/Day), it allows users to log daily habits, attach optional documentation links/notes, and monitor progress across yearly, monthly, weekly, and daily views.

## 2. Goals & Success Criteria
- **Daily Utility:** Fast, frictionless daily check-ins on both mobile and desktop with cloud synchronization across devices.
- **Portfolio Value:** Clean full-stack architecture (FastAPI + SQLAlchemy + PostgreSQL + modular Vanilla JS), JWT authentication with Guest Mode, automated tests, and live deployment.
- **Zero Drift Across Phases:** Phase 1 builds a complete local MVP with an auth-ready schema; Phase 2 adds Email/Password JWT authentication, Guest Mode, & cloud deployment; Phase 3 adds export, PWA, and testing polish.

## 3. Target Users & Access Modes
1. **Registered User (Daily Use):** Signs in via Email/Password (JWT) to sync habits and logs across devices.
2. **Guest / Portfolio Visitor:** One-click Demo/Guest access (Phase 2) to explore the full UI without creating an account.

## 4. Core User Experience (3-Level iOS Calendar Drill-Down)
Navigation preserves iOS-style breadcrumbs (`< 2026`, `< December`) and a floating bottom bar (`Today` pill on the left, `Manage Habits / Presets` pill on the right).

### Level 1 — Year View (Default Landing)
- Displays active year with `<` / `>` switcher and a slim annual progress bar.
- Responsive 12-month grid (2 cols small mobile, 3 cols mobile/tablet, 4 cols desktop).
- Each month card displays its name, monthly completion `%` badge, and compact date grid with today highlighted in red and logged days subtly tinted.
- Clicking any month opens **Month View**.

### Level 2 — Month View
- Header: `< {Year}` back pill on the left; `+` (Add Habit) & Manage/Presets controls on the right.
- Bold month title + compact summary strip (**Monthly Progress %**, **Current Streak**, **Longest Streak**).
- 7-column calendar grid (`S M T W T F S`) with today circled in red and colored progress dots under each date:
  - Green (`#30D158`): 100% completed
  - Amber (`#FF9F0A`): partial completion (1–99%)
  - None: 0%
- Clicking any date opens **Day & Week View**.

### Level 3 — Day & Week View
- Header: `< {Month}` back pill on the left; **View Toggle** (Daily Checklist ↔ Weekly Matrix) and `+` button on the right.
- Horizontal 7-day **Week Strip** (`S M T W T F S`) with active date highlighted; tapping any day switches context immediately.
- Selected date header (e.g., `Sunday – 13 Dec 2026`) + daily progress bar.
- **Daily Checklist Mode:** Interactive checkboxes with optimistic UI updates, plus an expandable per-habit drawer/row for optional `note` and `doc_link` (clickable external link icon when populated).
- **Weekly Matrix Mode:** Compact 7-day table showing each habit's checkmarks across Sunday–Saturday, `x/7` ratio, habit `%`, and overall weekly progress `%`.

## 5. Functional Requirements

### Habit Management & Starter Presets
- Full CRUD for habits (`name`, optional `category`).
- **Soft Delete (`is_active = False`):** Deleting a habit hides it from future logs without corrupting historical completion stats.
- **Starter Presets (`POST /api/habits/presets`):** One-click non-duplicate seeding for new/empty accounts:
  - `daily_essentials`: Membersihkan kamar, Sarapan, Olahraga, Membuang sampah, Belajar, Berbagi kebaikan, Ibadah, Melakukan hobi.
  - `student_focus`: Deep Work 2 Jam, Review Materi Kuliah, Latihan Coding, Baca 10 Halaman, Tidur Sebelum 23.00.
  - `wellness`: Minum 2L Air, Olahraga 30 Menit, Sarapan Sehat, Jalan 5.000 Langkah, Tanpa Layar Sebelum Tidur.

### Analytics & Progress Calculation
- Pure calculation logic isolated in `app/services/analytics.py` for easy unit testing.
- Computes daily `%`, weekly `%` & `x/7` per habit, monthly `%`, yearly `%`, `current_streak`, and `longest_streak`.

### Authentication & Sync (Phase 2)
- Email/Password authentication (`bcrypt` password hashing + Bearer JWT).
- Strict per-user isolation across all habit and calendar endpoints.
- One-click Guest/Demo account (`demo@fazztracker.app`) pre-seeded with realistic sample habits and logs for portfolio visitors.

### Export & Installability (Phase 3)
- CSV export (`GET /api/export/csv?start=...&end=...`) including habit status, notes, and `doc_link`.
- Progressive Web App (`manifest.json`, icons, mobile meta tags) so users can install FazzTracker to their phone home screen.

## 6. Technical Architecture
- **Workspace Location:** `Personal/FazzTracker/`
- **Backend:** Python, FastAPI, SQLAlchemy ORM, Pydantic v2, Uvicorn.
- **Database:** SQLite (`fazztracker.db`) for Phase 1 → PostgreSQL (Neon/Supabase) + Alembic migrations in Phase 2.
- **Frontend:** Vanilla HTML5, CSS3 (`tokens.css`, `styles.css`), Modular ES6 JavaScript (`api.js`, `state.js`, `app.js`, `views/*.js`) served by FastAPI from `static/`.
- **Design System:** iOS Calendar Dark Mode (`#000000` canvas, `#1C1C1E` cards, `#2C2C2E` borders, `#FF3B30` accent, `#30D158` complete, `#FF9F0A` partial).

### Data Model
1. `users`: `id`, `email` (unique), `name`, `auth_provider`, `password_hash` (nullable), `google_sub` (nullable, unique), `created_at`.
   - *Phase 1:* Auto-seed default user (`id=1`, `local@fazztracker.app`, `Fazz`) injected via `get_current_user()` dependency.
2. `habits`: `id`, `user_id` (FK), `name`, `category` (nullable), `is_active` (default `True`), `created_at`.
3. `habit_logs`: `id`, `user_id` (FK), `habit_id` (FK), `log_date` (Date), `completed` (bool), `doc_link` (nullable), `note` (nullable). Unique constraint on `(habit_id, log_date)`.

## 7. Phased Roadmap

| Phase | Scope | Exit Criteria |
| :--- | :--- | :--- |
| **Phase 1 — Core MVP (Local)** | Project structure, SQLite + auth-ready schema, Habits + Presets + Calendar APIs, 3-level iOS Calendar UI, `README.md`, `.gitignore`. | App runs cleanly via `uvicorn app.main:app --reload`; all 3 calendar views, checklist, weekly matrix, presets, notes/links, and progress sync work end-to-end. |
| **Phase 2 — Auth, Cloud & Deploy** | Email/Password JWT, Guest mode, PostgreSQL (Neon) + Alembic, live deployment (Vercel/Render). | Users can log in with Email/Password (or try Guest Mode) and sync data live across phone and laptop. |
| **Phase 3 — Polish & Portfolio Audit** | CSV Export, PWA setup, `pytest` suite for `analytics.py` & APIs, security/CORS audit, final README & portfolio screenshots. | All tests pass, security audit clean, live app installable on mobile and ready for portfolio showcase. |

## 8. Out of Scope (Initial Release)
- Push notifications / email reminders.
- Social/friend leaderboards or shared habits.
- Native iOS/Android binaries (covered by PWA in Phase 3).