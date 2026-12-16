# Project Context — FazzTracker

## Tech Stack
- **Backend:** Python, FastAPI, SQLAlchemy, Alembic (migrations), JWT Auth.
- **Database:** Neon PostgreSQL (prod/staging) & SQLite (local fallback).
- **Frontend:** Vanilla HTML5, CSS3 (`:root` theme presets), Vanilla JS, SVG charts.

## Key Features & Rules
- **Auth & Roles:** Email/password JWT, Admin account, dan in-memory Demo Sandbox tanpa merusak DB utama.
- **Core Mechanics:** Timezone-locked today-only checkboxes (editable notes & links), flexible schedules, routines, counters, skip limits, archiving, mood/energy check-ins, CSV export.
- **Database Rule:** Semua perubahan skema tabel wajib lewat migrasi Alembic baru (jangan edit file migrasi lama yang sudah jalan).
- **Git & Secrets:** Jangan pernah commit `.env` atau file database lokal.

## Local Run (Windows PowerShell)
- Aktifkan virtual environment (`.venv`) sebelum menjalankan server atau Alembic.
- Jalankan server lokal via Uvicorn dari folder `Personal\FazzTracker` sesuai entry point proyek.
