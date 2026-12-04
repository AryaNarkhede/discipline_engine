# Discipline Engine — Track C (Backend & Data)

Track C implements the **API Gateway**, **PostgreSQL / TimescaleDB Event Store**, **Focus Score & Fatigue Engine**, and **Gamification / XP Worker** for **Discipline Engine**.

## Architecture Overview

```
Local Core (Track B) ──▶ FastAPI API Gateway (JWT + Rate Limiter)
                              │
                              ├──▶ Event Store (TimescaleDB / SQLite)
                              │       ├── telemetry_events (hypertable)
                              │       ├── focus_sessions
                              │       ├── gamification_profiles
                              │       ├── quests_and_bosses
                              │       └── coach_insights
                              │
                              ├──▶ Focus Score & Fatigue Engine
                              │       ├── 5-min Focus Score (0–100)
                              │       ├── Anti-"Fake Work" idle/cadence gate
                              │       └── Rolling 15-min Fatigue Predictor
                              │
                              └──▶ Gamification / XP Worker
                                      ├── XP, Levels, Streaks & Sparks
                                      ├── Guilt-Free Time Vault
                                      └── Daily/Weekly Quests & Boss Fights
```

## Quick Start (Local Dev)

```bash
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate

pip install -r backend/requirements.txt
uvicorn backend.api.main:app --reload --port 8000
```

Interactive API docs: [http://localhost:8000/docs](http://localhost:8000/docs)

## Running Tests

```bash
pytest backend/tests -v
```

## Production Stack (TimescaleDB + Redis + API + Worker)

```bash
cd backend
docker compose up --build
```
