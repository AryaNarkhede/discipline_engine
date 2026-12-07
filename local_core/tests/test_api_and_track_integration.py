"""End-to-end tests for Track B API (Track A & Track D contracts) and Track C Cloud Sync."""

from datetime import datetime, timedelta, timezone
import uuid

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.api.main import app as track_c_app
from backend.api.rate_limiter import get_rate_limiter
from backend.db.database import Base, get_db
from local_core.api import create_app
from local_core.storage import LocalCoreStorage
from local_core.sync import CloudSyncClient


@pytest.fixture()
def track_c_client():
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

    track_c_app.dependency_overrides[get_db] = _override_get_db
    get_rate_limiter().reset()
    with TestClient(track_c_app) as client:
        yield client
    track_c_app.dependency_overrides.clear()
    get_rate_limiter().reset()


def test_track_a_and_track_d_http_contracts():
    storage = LocalCoreStorage(":memory:")
    app = create_app(storage=storage)

    with TestClient(app) as client:
        assert client.get("/health").status_code == 200

        # Track A batch push + deduplication
        eid = str(uuid.uuid4())
        batch_payload = {
            "events": [
                {
                    "event_id": eid,
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "source": "browser_ext",
                    "app_name": "chrome.exe",
                    "domain": "https://github.com/AryaNarkhede/discipline_engine?token=secret123",
                    "category": "deep_work",
                    "duration_sec": 300,
                    "idle_sec": 0,
                    "input_cadence_score": 0.9,
                    "tab_switches": 0,
                }
            ]
        }
        r1 = client.post("/events/batch", json=batch_payload)
        assert r1.status_code == 200
        assert r1.json()["accepted"] == 1

        r_dup = client.post("/events/batch", json=batch_payload)
        assert r_dup.status_code == 200
        assert r_dup.json()["accepted"] == 0
        assert r_dup.json()["duplicates_skipped"] == 1

        # Track A single-event fallback endpoint
        r_single = client.post(
            "/events",
            json={
                "event_id": str(uuid.uuid4()),
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "source": "browser_ext",
                "app_name": "chrome.exe",
                "domain": "docs.python.org",
                "category": "deep_work",
                "duration_sec": 1200,
                "idle_sec": 0,
                "input_cadence_score": 0.95,
                "tab_switches": 0,
            },
        )
        assert r_single.status_code == 200
        assert r_single.json()["accepted"] == 1

        # Track A & Track D GET /stats/live
        live = client.get("/stats/live")
        assert live.status_code == 200
        stats = live.json()
        assert stats["focus_score"] >= 90
        assert 95 <= stats["flow_integrity"] <= 100
        assert stats["xp_today"] > 0
        # 25 mins verified deep work (300s + 1200s = 1500s) deposits +5 Guilt-Free Vault mins
        assert stats["guilt_free_vault_mins"] == 5
        assert stats["current_app"] == "Chrome"
        assert stats["category"] == "Learning"

        # Track D POST /rules (blocklist + paused) -> reflected on Track A GET /rules
        rules_res = client.post(
            "/rules",
            json={"blocklist": ["news.ycombinator.com", "reddit.com"], "paused": True},
        )
        assert rules_res.status_code == 200
        rules_body = rules_res.json()
        assert rules_body["mode"] == "paused"
        assert rules_body["rules"]["news.ycombinator.com"] == "distraction"

        # Unpause -> back to focus
        client.post("/rules", json={"blocklist": ["reddit.com"], "paused": False})
        assert client.get("/rules").json()["mode"] == "focus"

        # Track D POST /break with ISO timestamp -> Track A receives epoch ms break_ends_at
        until_iso = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()
        brk = client.post("/break", json={"minutes": 5, "break_active_until": until_iso})
        assert brk.status_code == 200
        assert brk.json()["guilt_free_vault_mins"] == 0

        rules_after_break = client.get("/rules").json()
        assert rules_after_break["mode"] == "break"
        assert isinstance(rules_after_break["break_ends_at"], int)
        assert rules_after_break["break_ends_at"] > 1_700_000_000_000

    storage.close()


def test_dashboard_counts_saved_samples_once_and_credits_the_whole_batch():
    storage = LocalCoreStorage(":memory:")
    with TestClient(create_app(storage=storage)) as client:
        assert client.get("/stats/live").json()["last_event_at"] is None
        events = [
            {"event_id": str(uuid.uuid4()), "category": "deep_work", "app_name": "code.exe",
             "duration_sec": 760, "idle_sec": 10, "tab_switches": 1}
            for _ in range(2)
        ]
        assert client.post("/events/batch", json={"events": events}).json()["accepted"] == 2
        assert client.post("/events/batch", json={"events": events}).json()["duplicates_skipped"] == 2
        live = client.get("/stats/live?include_today=true").json()
        assert live["pending_sync_count"] == 2
        assert live["last_event_at"]
        assert live["guilt_free_vault_mins"] == 5
        assert live["today"]["category_seconds"] == {"Deep work": 1500}
        assert live["today"]["context_switches"] == 2
        assert live["today"]["blocks"] == [{"category": "Deep work", "seconds": 1500}]
    storage.close()


def test_end_to_end_sync_with_track_c_and_offline_resilience(track_c_client: TestClient):
    # 1. Register Track B user in Track C
    reg = track_c_client.post(
        "/api/v1/auth/register",
        json={
            "username": "anurag_trackb",
            "email": "anurag@example.com",
            "password": "securepassword123",
            "role": "Systems",
        },
    )
    assert reg.status_code == 201

    storage = LocalCoreStorage(":memory:")
    syncer = CloudSyncClient(
        storage,
        cloud_api_url="http://track-c.test",
        http_client=track_c_client,
    )
    app = create_app(storage=storage, sync_client=syncer)

    with TestClient(app) as client:
        # 2. Buffer events while offline (not authenticated yet -> stays in SQLite buffer)
        now = datetime.now(timezone.utc)
        for i in range(6):
            res = client.post(
                "/events",
                json={
                    "event_id": str(uuid.uuid4()),
                    "timestamp": (now - timedelta(minutes=30 - i * 5)).isoformat(),
                    "source": "os_agent" if i % 2 == 0 else "browser_ext",
                    "app_name": "Code.exe" if i % 2 == 0 else "chrome.exe",
                    "domain": None if i % 2 == 0 else "https://github.com/org/repo?secret=xyz",
                    "category": "deep_work",
                    "duration_sec": 300,
                    "idle_sec": 0,
                    "input_cadence_score": 0.92,
                    "tab_switches": 0,
                    "intentional": True,
                },
            )
            assert res.status_code == 200

        # Offline sync attempt keeps events safely in SQLite buffer
        offline_sync = client.post("/sync")
        assert offline_sync.status_code == 200
        assert offline_sync.json()["ok"] is False
        assert client.get("/stats/live").json()["pending_sync_count"] == 6

        # 3. Authenticate Track B -> Track C and sync
        auth_res = client.post(
            "/cloud/auth",
            json={"username_or_email": "anurag_trackb", "password": "securepassword123"},
        )
        assert auth_res.status_code == 200

        sync_res = client.post("/sync")
        assert sync_res.status_code == 200
        s_body = sync_res.json()
        assert s_body["ok"] is True
        assert s_body["pushed"] == 6
        assert s_body["accepted"] == 6

        # Buffer is now marked synced and local Vault reflects Track C's computed 6 vault mins
        live_b = client.get("/stats/live").json()
        assert live_b["pending_sync_count"] == 0
        assert live_b["synced_count"] == 6
        assert live_b["guilt_free_vault_mins"] == 6

        # 4. Verify Track C stored and processed the exact telemetry
        token = storage.get_cloud_token()
        c_live = track_c_client.get(
            "/api/v1/telemetry/live",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert c_live.status_code == 200
        assert c_live.json()["focus_score"] == 100
        assert c_live.json()["profile"]["total_xp"] > 0

    storage.close()
