"""Part 1 Tests — Database schema, ORM models, and Pydantic data contracts."""

from datetime import datetime, timezone
from pathlib import Path

import pytest
from pydantic import ValidationError
from sqlalchemy import create_engine, inspect
from sqlalchemy.orm import sessionmaker

from backend.db.database import Base
from backend.db.orm_models import (
    CoachInsight,
    FocusSession,
    GamificationProfile,
    QuestOrBoss,
    TelemetryEvent,
    User,
)
from backend.models.schemas import TelemetryBatchIn, TelemetryEventIn


def test_timescaledb_schema_sql_contains_expected_tables():
    schema_path = Path("backend/db/schema.sql")
    sql = schema_path.read_text(encoding="utf-8")
    for table in (
        "users",
        "telemetry_events",
        "focus_sessions",
        "gamification_profiles",
        "quests_and_bosses",
        "coach_insights",
    ):
        assert f"CREATE TABLE IF NOT EXISTS {table}" in sql
    assert "create_hypertable('telemetry_events', 'time'" in sql


def test_orm_tables_create_and_roundtrip_in_sqlite():
    eng = create_engine("sqlite:///:memory:", future=True)
    Base.metadata.create_all(bind=eng)
    inspector = inspect(eng)
    tables = set(inspector.get_table_names())
    assert {
        "users",
        "telemetry_events",
        "focus_sessions",
        "gamification_profiles",
        "quests_and_bosses",
        "coach_insights",
    }.issubset(tables)

    Session = sessionmaker(bind=eng, future=True)
    with Session() as db:
        user = User(username="arun", email="arun@example.com", password_hash="hashed")
        db.add(user)
        db.flush()

        profile = GamificationProfile(user_id=user.user_id)
        db.add(profile)

        ev = TelemetryEvent(
            time=datetime.now(timezone.utc),
            user_id=user.user_id,
            source="browser_ext",
            app_name="chrome.exe",
            domain="github.com",
            category="Deep work",
            duration_sec=120,
            idle_sec=5,
            input_cadence_score=0.85,
            tab_switches=1,
        )
        db.add(ev)
        db.commit()

        fetched = db.query(TelemetryEvent).filter_by(user_id=user.user_id).one()
        assert fetched.domain == "github.com"
        assert fetched.category == "Deep work"


def test_telemetry_schema_normalizes_categories_and_rejects_invalid():
    ev = TelemetryEventIn(
        source="os_agent",
        app_name="Code.exe",
        category="deep_work",
        duration_sec=300,
        idle_sec=10,
        input_cadence_score=0.9,
        tab_switches=2,
    )
    assert ev.category == "Deep work"
    assert ev.timestamp.tzinfo is not None

    with pytest.raises(ValidationError):
        TelemetryEventIn(
            source="os_agent",
            app_name="Code.exe",
            category="Deep work",
            duration_sec=30,
            idle_sec=45,  # idle > duration must fail
        )

    with pytest.raises(ValidationError):
        TelemetryBatchIn(events=[])
