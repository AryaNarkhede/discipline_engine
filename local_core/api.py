"""FastAPI HTTP server for Track B Local Core (127.0.0.1:47291)."""

from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Any
import uuid

from fastapi import FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field

from local_core.classifier import classify_os_window, normalize_category
from local_core.config import get_local_settings
from local_core.storage import LocalCoreStorage
from local_core.sync import CloudSyncClient


class RawEventIn(BaseModel):
    """Telemetry event accepted from Track A Chrome Extension or Track B OS Agent."""

    model_config = ConfigDict(extra="ignore")

    event_id: str = Field(default_factory=lambda: str(uuid.uuid4()), min_length=4, max_length=64)
    timestamp: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    source: str = Field(default="browser_ext")
    app_name: str = Field(default="unknown", min_length=1, max_length=255)
    domain: str | None = Field(default=None, max_length=512)
    category: str = Field(default="uncategorized", max_length=32)
    duration_sec: int = Field(..., gt=0, le=3600)
    idle_sec: int = Field(default=0, ge=0, le=3600)
    input_cadence_score: float = Field(default=1.0, ge=0.0, le=1.0)
    tab_switches: int = Field(default=0, ge=0, le=500)
    intentional: bool = False
    window_title: str | None = Field(default=None, max_length=512)


class EventBatchIn(BaseModel):
    """Batch telemetry payload pushed by Track A or OS Agent."""

    model_config = ConfigDict(extra="ignore")

    events: list[RawEventIn] = Field(..., min_length=1, max_length=500)


class RulesUpdateIn(BaseModel):
    """Rules / blocklist / pause sync payload sent by Track D Privacy page."""

    model_config = ConfigDict(extra="ignore")

    blocklist: list[str] | None = None
    paused: bool | None = None
    rules: dict[str, str] | None = None


class BreakActivateIn(BaseModel):
    """Guilt-Free Break notification sent by Track D dashboard."""

    model_config = ConfigDict(extra="ignore")

    minutes: int = Field(..., ge=1, le=180)
    break_active_until: str | int | float | None = None


class CloudAuthIn(BaseModel):
    """Optional Track C account binding for Local Core cloud sync."""

    model_config = ConfigDict(extra="ignore")

    username_or_email: str | None = None
    password: str | None = None
    access_token: str | None = None


def _prepare_event_dict(ev: RawEventIn, storage: LocalCoreStorage) -> dict[str, Any]:
    """Classify if needed using transient window_title, then drop raw window_title."""
    category = normalize_category(ev.category)
    domain = ev.domain
    if ev.window_title and (category == "uncategorized" or domain is None):
        rules_state = storage.get_rules_state()
        inferred_cat, domain_hint = classify_os_window(
            ev.app_name,
            ev.window_title,
            rules=rules_state.get("rules"),
            blocklist=rules_state.get("blocklist"),
        )
        if category == "uncategorized":
            category = inferred_cat
        if domain is None:
            domain = domain_hint

    return {
        "event_id": ev.event_id,
        "timestamp": ev.timestamp,
        "source": ev.source,
        "app_name": ev.app_name,
        "domain": domain,
        "category": category,
        "duration_sec": ev.duration_sec,
        "idle_sec": min(ev.duration_sec, ev.idle_sec),
        "input_cadence_score": ev.input_cadence_score,
        "tab_switches": ev.tab_switches,
        "intentional": ev.intentional,
    }


def create_app(
    storage: LocalCoreStorage | None = None,
    sync_client: CloudSyncClient | None = None,
) -> FastAPI:
    """Create a configured FastAPI Local Core application."""
    settings = get_local_settings()
    owns_storage = storage is None
    store = storage or LocalCoreStorage(
        db_path=settings.local_core_db_path,
        privacy_strict_mode=settings.privacy_strict_mode,
        fake_work_idle_threshold_sec=settings.fake_work_idle_threshold_sec,
    )
    owns_sync = sync_client is None
    syncer = sync_client or CloudSyncClient(
        store,
        cloud_api_url=settings.cloud_api_url,
        access_token=settings.cloud_access_token,
        username=settings.cloud_username,
        password=settings.cloud_password,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        yield
        if owns_sync:
            syncer.close()
        if owns_storage:
            store.close()

    application = FastAPI(
        title="Discipline Engine — Track B Local Core",
        version="1.0.0",
        description="On-device privacy redaction, SQLite offline buffer, OS telemetry & Track C sync.",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.state.storage = store
    application.state.sync_client = syncer

    @application.get("/", tags=["Health"])
    def root() -> dict[str, str]:
        return {
            "service": "discipline-engine-track-b",
            "status": "ok",
            "docs": "/docs",
            "health": "/health",
            "stats": "/stats/live",
            "rules": "/rules",
        }

    @application.get("/health", tags=["Health"])
    def healthcheck() -> dict[str, str]:
        return {"status": "ok", "service": "discipline-engine-track-b"}

    @application.post("/events/batch", tags=["Telemetry"])
    def ingest_batch(payload: EventBatchIn) -> dict[str, Any]:
        cleaned = [_prepare_event_dict(ev, store) for ev in payload.events]
        accepted, duplicates = store.enqueue_events(cleaned)
        return {
            "ok": True,
            "accepted": accepted,
            "duplicates_skipped": duplicates,
            "live": store.get_live_stats(),
        }

    @application.post("/events", tags=["Telemetry"])
    def ingest_single(payload: RawEventIn) -> dict[str, Any]:
        cleaned = [_prepare_event_dict(payload, store)]
        accepted, duplicates = store.enqueue_events(cleaned)
        return {
            "ok": True,
            "accepted": accepted,
            "duplicates_skipped": duplicates,
            "live": store.get_live_stats(),
        }

    @application.get("/stats/live", tags=["Telemetry"])
    def get_live_stats(include_today: bool = False) -> dict[str, Any]:
        return store.get_live_stats(include_today=include_today)

    @application.get("/rules", tags=["Rules"])
    def get_rules() -> dict[str, Any]:
        return store.get_rules_state()

    @application.post("/rules", tags=["Rules"])
    def update_rules(payload: RulesUpdateIn) -> dict[str, Any]:
        return store.update_rules(
            blocklist=payload.blocklist,
            paused=payload.paused,
            rules=payload.rules,
        )

    @application.post("/break", tags=["Break"])
    def activate_break(payload: BreakActivateIn) -> dict[str, Any]:
        return store.activate_break(
            minutes=payload.minutes,
            break_active_until=payload.break_active_until,
        )

    @application.post("/sync", tags=["Cloud Sync"])
    def trigger_sync() -> dict[str, Any]:
        res = syncer.sync_once()
        return {
            "ok": res.ok,
            "pushed": res.pushed,
            "accepted": res.accepted,
            "duplicates_skipped": res.duplicates_skipped,
            "error": res.error,
        }

    @application.post("/cloud/auth", tags=["Cloud Sync"])
    def configure_cloud_auth(payload: CloudAuthIn) -> dict[str, Any]:
        if payload.access_token:
            store.set_cloud_credentials(token=payload.access_token, username=payload.username_or_email)
            return {"ok": True, "authenticated": True}
        if payload.username_or_email and payload.password:
            try:
                syncer.authenticate(payload.username_or_email, payload.password)
                return {"ok": True, "authenticated": True}
            except Exception as exc:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail=f"Track C authentication failed: {exc}",
                ) from exc
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide access_token or username_or_email + password",
        )

    return application


app = create_app()
