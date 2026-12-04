"""Strict Pydantic v2 schemas for telemetry ingestion, gamification, and dashboard APIs."""

from datetime import date, datetime, timezone
from typing import Literal
import uuid

from pydantic import BaseModel, ConfigDict, Field, model_validator


TelemetrySource = Literal["browser_ext", "os_agent"]
WorkCategory = Literal["Deep work", "Communication", "Learning", "Distraction", "Uncategorized"]

CATEGORY_ALIASES: dict[str, WorkCategory] = {
    "deep_work": "Deep work",
    "deep work": "Deep work",
    "communication": "Communication",
    "learning": "Learning",
    "distraction": "Distraction",
    "entertainment": "Distraction",
    "shallow": "Communication",
    "neutral": "Uncategorized",
    "uncategorized": "Uncategorized",
}


class TelemetryEventIn(BaseModel):
    """Sanitized local telemetry payload pushed by Local Core."""

    model_config = ConfigDict(extra="forbid")

    event_id: str = Field(default_factory=lambda: str(uuid.uuid4()), min_length=8, max_length=64)
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    source: TelemetrySource
    app_name: str = Field(..., min_length=1, max_length=128)
    domain: str | None = Field(default=None, max_length=255)
    category: str = Field(default="Uncategorized", max_length=32)
    duration_sec: int = Field(..., gt=0, le=3600)
    idle_sec: int = Field(default=0, ge=0)
    input_cadence_score: float = Field(default=1.0, ge=0.0, le=1.0)
    tab_switches: int = Field(default=0, ge=0, le=500)
    intentional: bool = False

    @model_validator(mode="after")
    def validate_and_normalize(self) -> "TelemetryEventIn":
        if self.idle_sec > self.duration_sec:
            raise ValueError("idle_sec cannot exceed duration_sec")

        normalized = CATEGORY_ALIASES.get(self.category.strip().lower())
        if normalized is None:
            raise ValueError(
                f"Unsupported category '{self.category}'. "
                "Expected one of Deep work, Communication, Learning, Distraction, Uncategorized."
            )
        self.category = normalized
        if self.timestamp.tzinfo is None:
            self.timestamp = self.timestamp.replace(tzinfo=timezone.utc)
        return self


class TelemetryBatchIn(BaseModel):
    """Batch ingestion request from Local Core."""

    model_config = ConfigDict(extra="forbid")

    events: list[TelemetryEventIn] = Field(..., min_length=1, max_length=500)
    process_immediately: bool = True


class TelemetryIngestOut(BaseModel):
    accepted: int
    duplicates_skipped: int
    sessions_created: int
    xp_awarded: int
    fatigue_alert: str | None = None


class UserRegisterIn(BaseModel):
    username: str = Field(..., min_length=2, max_length=64, pattern=r"^[a-zA-Z0-9_.-]+$")
    email: str = Field(..., min_length=5, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)
    role: str = Field(default="Engineer", max_length=32)
    avatar: str = Field(default="🧑", max_length=16)
    daily_goal_mins: int = Field(default=180, ge=30, le=720)


class UserLoginIn(BaseModel):
    username_or_email: str = Field(..., min_length=2, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    user_id: str
    username: str
    email: str
    role: str
    avatar: str
    daily_goal_mins: int


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class FocusSessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    session_id: str
    start_time: datetime
    end_time: datetime
    primary_category: str
    focus_score: int
    deep_work_mins: float
    active_mins: float
    switch_count: int
    is_fake_work: bool
    fatigue_flagged: bool
    xp_earned: int
    vault_mins_earned: int


class GamificationProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    user_id: str
    total_xp: int
    level: int
    xp_in_level: int
    xp_needed: int
    current_streak: int
    longest_streak: int
    sparks: int
    freeze_tokens: int
    guilt_free_vault_mins: int
    break_active_until: datetime | None = None
    active_boss_id: str | None = None


class QuestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    kind: str
    title: str
    description: str
    difficulty: str
    target_mins: int
    progress_mins: float
    progress_pct: float = 0.0
    current_hp: int
    max_hp: int
    xp_reward: int
    sparks_reward: int
    status: str
    deadline: datetime | None = None


class BossCreateIn(BaseModel):
    title: str = Field(..., min_length=2, max_length=160)
    target_mins: int = Field(default=120, ge=25, le=1200)
    deadline: datetime | None = None


class VaultBreakIn(BaseModel):
    minutes: int = Field(..., ge=5, le=120)


class VaultBreakOut(BaseModel):
    break_active_until: datetime
    remaining_vault_mins: int
    message: str


class CoachInsightOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    date: date
    fatigue_window: str
    summary_text: str
    experiment_suggestion: str
    avg_focus_score: int


class SquadMemberOut(BaseModel):
    username: str
    avatar: str
    role: str
    goal_pct: int
    is_you: bool = False


class SquadLeaderboardOut(BaseModel):
    members: list[SquadMemberOut]
    coop_boss_name: str
    coop_boss_progress_mins: int
    coop_boss_max_mins: int
