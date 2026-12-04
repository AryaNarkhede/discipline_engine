"""Part 4 Tests — FastAPI API Gateway, JWT Auth, Rate Limiting & End-to-End Flow."""

from datetime import datetime, timedelta, timezone
import uuid

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.api.main import app
from backend.api.rate_limiter import get_rate_limiter
from backend.config import get_settings
from backend.db.database import Base, get_db


@pytest.fixture()
def client():
    eng = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=eng)
    TestingSession = sessionmaker(bind=eng, autoflush=False, autocommit=False, expire_on_commit=False)

    def _override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_get_db
    get_rate_limiter().reset()
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()
    get_rate_limiter().reset()


def _register_and_auth(client: TestClient, username: str = "arunmtr45", email: str = "arun@example.com"):
    res = client.post(
        "/api/v1/auth/register",
        json={
            "username": username,
            "email": email,
            "password": "supersecurepassword",
            "role": "Backend",
        },
    )
    assert res.status_code == 201
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_health_and_auth_flow(client: TestClient):
    root = client.get("/")
    assert root.status_code == 200
    assert root.json()["docs"] == "/docs"

    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    headers = _register_and_auth(client)
    me = client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["username"] == "arunmtr45"

    # Duplicate registration returns 409
    dup = client.post(
        "/api/v1/auth/register",
        json={"username": "arunmtr45", "email": "other@example.com", "password": "password123"},
    )
    assert dup.status_code == 409

    # Login with username works
    login_ok = client.post(
        "/api/v1/auth/login",
        json={"username_or_email": "arunmtr45", "password": "supersecurepassword"},
    )
    assert login_ok.status_code == 200
    assert "access_token" in login_ok.json()


def test_end_to_end_telemetry_ingest_dashboard_vault_boss_and_squad(client: TestClient):
    headers = _register_and_auth(client)
    now = datetime.now(timezone.utc)

    # Ingest 6 five-minute verified deep work blocks (30 mins -> 6 vault mins)
    events = [
        {
            "event_id": str(uuid.uuid4()),
            "timestamp": (now - timedelta(minutes=30 - i * 5)).isoformat(),
            "source": "os_agent",
            "app_name": "Code.exe",
            "category": "Deep work",
            "duration_sec": 300,
            "idle_sec": 0,
            "input_cadence_score": 0.92,
            "tab_switches": 0,
            "intentional": True,
        }
        for i in range(6)
    ]

    ingest_res = client.post(
        "/api/v1/telemetry/ingest",
        headers=headers,
        json={"events": events, "process_immediately": True},
    )
    assert ingest_res.status_code == 200
    body = ingest_res.json()
    assert body["accepted"] == 6
    assert body["duplicates_skipped"] == 0
    assert body["sessions_created"] == 6
    assert body["xp_awarded"] > 0

    # Sending the exact same event_ids again must deduplicate cleanly
    dup_res = client.post(
        "/api/v1/telemetry/ingest",
        headers=headers,
        json={"events": events[:2], "process_immediately": True},
    )
    assert dup_res.status_code == 200
    assert dup_res.json()["accepted"] == 0
    assert dup_res.json()["duplicates_skipped"] == 2

    # Live HUD reflects Focus Score & Vault balance
    live = client.get("/api/v1/telemetry/live", headers=headers)
    assert live.status_code == 200
    assert live.json()["focus_score"] == 100
    assert live.json()["profile"]["guilt_free_vault_mins"] == 6

    # Dashboard summary matches frontend shape
    summary = client.get("/api/v1/dashboard/summary", headers=headers)
    assert summary.status_code == 200
    s_data = summary.json()
    assert s_data["totalXP"] > 0
    assert len(s_data["days"]) == 14
    assert len(s_data["quests"]["daily"]) == 3
    assert s_data["boss"] is not None

    # Redeem 5 minutes from Guilt-Free Time Vault
    brk = client.post("/api/v1/vault/break", headers=headers, json={"minutes": 5})
    assert brk.status_code == 200
    assert brk.json()["remaining_vault_mins"] == 1

    # Requesting more than remaining fails with 400
    brk_fail = client.post("/api/v1/vault/break", headers=headers, json={"minutes": 10})
    assert brk_fail.status_code == 400

    # Create a custom deadline boss fight
    boss_res = client.post(
        "/api/v1/boss",
        headers=headers,
        json={"title": "OS Lab Submission", "target_mins": 180},
    )
    assert boss_res.status_code == 201
    assert boss_res.json()["title"] == "OS Lab Submission"
    assert boss_res.json()["max_hp"] == 180

    # Squad leaderboard and coach insights endpoints respond cleanly
    squad = client.get("/api/v1/squad/leaderboard", headers=headers)
    assert squad.status_code == 200
    assert any(m["is_you"] for m in squad.json()["members"])

    insights = client.get("/api/v1/insights/coach", headers=headers)
    assert insights.status_code == 200
    assert len(insights.json()) >= 1


def test_ingest_rate_limiter_enforces_429(client: TestClient, monkeypatch):
    headers = _register_and_auth(client, username="ratelimituser", email="rl@example.com")
    settings = get_settings()
    monkeypatch.setattr(settings, "rate_limit_ingest_per_min", 2)

    payload = {
        "events": [
            {
                "event_id": str(uuid.uuid4()),
                "source": "browser_ext",
                "app_name": "chrome.exe",
                "domain": "github.com",
                "category": "Deep work",
                "duration_sec": 60,
            }
        ],
        "process_immediately": False,
    }

    for _ in range(2):
        # Generate unique event_id per request
        payload["events"][0]["event_id"] = str(uuid.uuid4())
        r = client.post("/api/v1/telemetry/ingest", headers=headers, json=payload)
        assert r.status_code == 200

    payload["events"][0]["event_id"] = str(uuid.uuid4())
    blocked = client.post("/api/v1/telemetry/ingest", headers=headers, json=payload)
    assert blocked.status_code == 429
    assert "Retry-After" in blocked.headers
