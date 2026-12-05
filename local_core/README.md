# Discipline Engine — Track B (OS Agent & Local Core)

Track B implements the **Windows OS Activity Agent**, **On-Device Privacy Redaction Engine**, **SQLite Offline Telemetry Buffer**, **Local Core HTTP Server (`127.0.0.1:47291`)**, and **Track C Cloud Sync Worker** for **Discipline Engine**.

## Architecture & Track Integration

```
Track A (Chrome Extension) ──▶ POST /events/batch ──┐
                                                    ▼
OS Agent (Win32 Foreground + HID Idle) ──▶ Local Core (:47291)
                                            ├── Privacy Redaction (URLs, JWTs, emails, window titles)
                                            ├── SQLite Buffer (offline-first queue + rule cache)
                                            ├── Focus Score, Anti-Fake-Work & Fatigue Predictor
                                            ├── GET /stats/live & GET/POST /rules & POST /break ──▶ Track D (React UI) & Track A
                                            └── Background Sync (JWT) ──▶ Track C (/api/v1/telemetry/ingest)
```

## Quick Start

```powershell
# From repository root (using shared .venv)
.\.venv\Scripts\Activate.ps1
pip install -r local_core/requirements.txt

# Start Local Core + OS Agent + Cloud Sync on 127.0.0.1:47291
python -m local_core.run
```

Interactive API docs: [http://127.0.0.1:47291/docs](http://127.0.0.1:47291/docs)

## Running Tests

```powershell
pytest local_core/tests -v
```
