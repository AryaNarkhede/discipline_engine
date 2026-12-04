"""SQLAlchemy ORM models mapping to the TimescaleDB / PostgreSQL & SQLite schema."""

from datetime import date, datetime, timezone
import uuid

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.db.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _new_uuid() -> str:
    return str(uuid.uuid4())


class User(Base):
    """Registered user account and squad identity."""

    __tablename__ = "users"

    user_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    username: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False, default="Engineer")
    avatar: Mapped[str] = mapped_column(String(16), nullable=False, default="🧑")
    daily_goal_mins: Mapped[int] = mapped_column(Integer, nullable=False, default=180)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)

    profile: Mapped["GamificationProfile | None"] = relationship(
        back_populates="user", uselist=False, cascade="all, delete-orphan"
    )


class TelemetryEvent(Base):
    """Sanitized local telemetry event ingested from the Browser Extension or OS Agent."""

    __tablename__ = "telemetry_events"
    __table_args__ = (
        Index("idx_telemetry_user_time", "user_id", "time"),
        Index("idx_telemetry_user_processed", "user_id", "processed", "time"),
    )

    event_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.user_id", ondelete="CASCADE"), nullable=False
    )
    source: Mapped[str] = mapped_column(String(32), nullable=False)
    app_name: Mapped[str] = mapped_column(String(128), nullable=False)
    domain: Mapped[str | None] = mapped_column(String(255), nullable=True)
    category: Mapped[str] = mapped_column(String(32), nullable=False)
    duration_sec: Mapped[int] = mapped_column(Integer, nullable=False)
    idle_sec: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    input_cadence_score: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)
    tab_switches: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    intentional: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    processed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class FocusSession(Base):
    """Coherent focus session produced by sessionizing raw telemetry windows."""

    __tablename__ = "focus_sessions"
    __table_args__ = (Index("idx_focus_sessions_user_start", "user_id", "start_time"),)

    session_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.user_id", ondelete="CASCADE"), nullable=False
    )
    start_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    end_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    primary_category: Mapped[str] = mapped_column(String(32), nullable=False)
    focus_score: Mapped[int] = mapped_column(Integer, nullable=False)
    deep_work_mins: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    active_mins: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    switch_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_fake_work: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    fatigue_flagged: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    xp_earned: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    vault_mins_earned: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)


class GamificationProfile(Base):
    """Per-user XP, level, streaks, sparks, and Guilt-Free Time Vault balance."""

    __tablename__ = "gamification_profiles"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.user_id", ondelete="CASCADE"), primary_key=True
    )
    total_xp: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    level: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    xp_in_level: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    xp_needed: Mapped[int] = mapped_column(Integer, nullable=False, default=100)
    current_streak: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    longest_streak: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    sparks: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    freeze_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=2)
    guilt_free_vault_mins: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    break_active_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    active_boss_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    last_active_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)

    user: Mapped[User] = relationship(back_populates="profile")


class QuestOrBoss(Base):
    """Daily/weekly quest or deadline boss fight tracked for a user."""

    __tablename__ = "quests_and_bosses"
    __table_args__ = (Index("idx_quests_user_kind_status", "user_id", "kind", "status"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.user_id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    difficulty: Mapped[str] = mapped_column(String(16), nullable=False, default="medium")
    target_mins: Mapped[int] = mapped_column(Integer, nullable=False, default=120)
    progress_mins: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    current_hp: Mapped[int] = mapped_column(Integer, nullable=False, default=120)
    max_hp: Mapped[int] = mapped_column(Integer, nullable=False, default=120)
    xp_reward: Mapped[int] = mapped_column(Integer, nullable=False, default=100)
    sparks_reward: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="active")
    deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    quest_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)


class CoachInsight(Base):
    """Daily aggregated insight and fatigue nudge produced for the AI Coach."""

    __tablename__ = "coach_insights"
    __table_args__ = (Index("idx_coach_insights_user_date", "user_id", "date"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.user_id", ondelete="CASCADE"), nullable=False
    )
    date: Mapped[date] = mapped_column(Date, nullable=False)
    fatigue_window: Mapped[str] = mapped_column(String(64), nullable=False, default="None detected")
    summary_text: Mapped[str] = mapped_column(Text, nullable=False)
    experiment_suggestion: Mapped[str] = mapped_column(Text, nullable=False)
    avg_focus_score: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)
