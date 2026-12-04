"""FastAPI API Gateway for Discipline Engine (Track C)."""

from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone

from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import or_
from sqlalchemy.orm import Session

from backend.api.auth import (
    create_access_token,
    get_current_user,
    hash_password,
    verify_password,
)
from backend.api.rate_limiter import rate_limit_dependency
from backend.config import get_settings
from backend.db.database import get_db, init_db
from backend.db.orm_models import (
    CoachInsight,
    FocusSession,
    GamificationProfile,
    QuestOrBoss,
    TelemetryEvent,
    User,
)
from backend.models.schemas import (
    BossCreateIn,
    CoachInsightOut,
    FocusSessionOut,
    GamificationProfileOut,
    QuestOut,
    SquadLeaderboardOut,
    SquadMemberOut,
    TelemetryBatchIn,
    TelemetryIngestOut,
    TokenOut,
    UserLoginIn,
    UserOut,
    UserRegisterIn,
    VaultBreakIn,
    VaultBreakOut,
)
from backend.workers.gamification_worker import (
    ensure_default_quests_and_boss,
    process_user_telemetry,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


settings = get_settings()
app = FastAPI(
    title="Discipline Engine — Track C API Gateway",
    version="1.0.0",
    description="Telemetry ingestion, Focus Score engine, Gamification & Guilt-Free Vault APIs.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _to_quest_out(q: QuestOrBoss) -> QuestOut:
    pct = min(100.0, round((q.progress_mins / q.target_mins) * 100.0, 1)) if q.target_mins > 0 else 0.0
    return QuestOut(
        id=q.id,
        kind=q.kind,
        title=q.title,
        description=q.description,
        difficulty=q.difficulty,
        target_mins=q.target_mins,
        progress_mins=round(q.progress_mins, 2),
        progress_pct=pct,
        current_hp=q.current_hp,
        max_hp=q.max_hp,
        xp_reward=q.xp_reward,
        sparks_reward=q.sparks_reward,
        status=q.status,
        deadline=q.deadline,
    )


@app.get("/", tags=["Health"])
def root() -> dict[str, str]:
    return {
        "service": "discipline-engine-track-c",
        "status": "ok",
        "docs": "/docs",
        "health": "/health",
    }


@app.get("/health", tags=["Health"])
def healthcheck() -> dict[str, str]:
    return {"status": "ok", "service": "discipline-engine-track-c"}


# ── Authentication ───────────────────────────────────────────────────────────

@app.post("/api/v1/auth/register", response_model=TokenOut, status_code=status.HTTP_201_CREATED, tags=["Auth"])
def register(payload: UserRegisterIn, db: Session = Depends(get_db)) -> TokenOut:
    existing = (
        db.query(User)
        .filter(or_(User.username == payload.username, User.email == payload.email))
        .first()
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Username or email already registered",
        )

    user = User(
        username=payload.username,
        email=payload.email,
        password_hash=hash_password(payload.password),
        role=payload.role,
        avatar=payload.avatar,
        daily_goal_mins=payload.daily_goal_mins,
    )
    db.add(user)
    db.flush()

    profile = GamificationProfile(user_id=user.user_id)
    db.add(profile)
    db.flush()
    ensure_default_quests_and_boss(db, user.user_id, datetime.now(timezone.utc).date())
    db.commit()
    db.refresh(user)

    token = create_access_token(user.user_id, user.username)
    return TokenOut(access_token=token, user=UserOut.model_validate(user))


@app.post("/api/v1/auth/login", response_model=TokenOut, tags=["Auth"])
def login(payload: UserLoginIn, db: Session = Depends(get_db)) -> TokenOut:
    user = (
        db.query(User)
        .filter(
            or_(
                User.username == payload.username_or_email,
                User.email == payload.username_or_email,
            )
        )
        .first()
    )
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid credentials",
        )

    token = create_access_token(user.user_id, user.username)
    return TokenOut(access_token=token, user=UserOut.model_validate(user))


@app.get("/api/v1/auth/me", response_model=UserOut, tags=["Auth"])
def get_me(current_user: User = Depends(get_current_user)) -> UserOut:
    return UserOut.model_validate(current_user)


# ── Telemetry Ingestion & Worker ─────────────────────────────────────────────

@app.post(
    "/api/v1/telemetry/ingest",
    response_model=TelemetryIngestOut,
    tags=["Telemetry"],
    dependencies=[rate_limit_dependency("ingest", lambda: get_settings().rate_limit_ingest_per_min)],
)
def ingest_telemetry(
    payload: TelemetryBatchIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TelemetryIngestOut:
    incoming_ids = [ev.event_id for ev in payload.events]
    existing_ids = {
        row[0]
        for row in db.query(TelemetryEvent.event_id)
        .filter(TelemetryEvent.event_id.in_(incoming_ids))
        .all()
    }

    accepted = 0
    duplicates_skipped = 0
    seen_in_batch: set[str] = set()

    for ev in payload.events:
        if ev.event_id in existing_ids or ev.event_id in seen_in_batch:
            duplicates_skipped += 1
            continue
        seen_in_batch.add(ev.event_id)
        db.add(
            TelemetryEvent(
                event_id=ev.event_id,
                time=ev.timestamp,
                user_id=current_user.user_id,
                source=ev.source,
                app_name=ev.app_name,
                domain=ev.domain,
                category=ev.category,
                duration_sec=ev.duration_sec,
                idle_sec=ev.idle_sec,
                input_cadence_score=ev.input_cadence_score,
                tab_switches=ev.tab_switches,
                intentional=ev.intentional,
                processed=False,
            )
        )
        accepted += 1

    db.commit()

    sessions_created = 0
    xp_awarded = 0
    fatigue_alert: str | None = None
    if payload.process_immediately and accepted > 0:
        res = process_user_telemetry(db, current_user.user_id)
        sessions_created = res.sessions_created
        xp_awarded = res.xp_awarded
        fatigue_alert = res.fatigue_alert

    return TelemetryIngestOut(
        accepted=accepted,
        duplicates_skipped=duplicates_skipped,
        sessions_created=sessions_created,
        xp_awarded=xp_awarded,
        fatigue_alert=fatigue_alert,
    )


@app.post("/api/v1/worker/run", tags=["Worker"])
def run_worker_for_user(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    res = process_user_telemetry(db, current_user.user_id)
    return {
        "events_processed": res.events_processed,
        "sessions_created": res.sessions_created,
        "xp_awarded": res.xp_awarded,
        "fatigue_alert": res.fatigue_alert,
    }


@app.get(
    "/api/v1/telemetry/live",
    tags=["Telemetry"],
    dependencies=[rate_limit_dependency("api", lambda: get_settings().rate_limit_api_per_min)],
)
def get_live_hud(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    profile = db.get(GamificationProfile, current_user.user_id)
    recent_sessions = (
        db.query(FocusSession)
        .filter(FocusSession.user_id == current_user.user_id)
        .order_by(FocusSession.start_time.desc())
        .limit(12)
        .all()
    )

    latest = recent_sessions[0] if recent_sessions else None
    active_boss = (
        db.query(QuestOrBoss)
        .filter(
            QuestOrBoss.user_id == current_user.user_id,
            QuestOrBoss.kind == "boss",
            QuestOrBoss.status == "active",
        )
        .first()
    )
    latest_insight = (
        db.query(CoachInsight)
        .filter(CoachInsight.user_id == current_user.user_id)
        .order_by(CoachInsight.created_at.desc())
        .first()
    )

    flow_integrity = 100
    if latest is not None:
        p_switch = min(1.0, latest.switch_count / 10.0)
        flow_integrity = int(round((1.0 - p_switch) * 100.0))

    return {
        "focus_score": latest.focus_score if latest else 0,
        "flow_integrity": flow_integrity,
        "is_fake_work": latest.is_fake_work if latest else False,
        "fatigue_flagged": latest.fatigue_flagged if latest else False,
        "fatigue_alert": (
            latest_insight.summary_text
            if latest_insight and latest_insight.fatigue_window != "None detected"
            else None
        ),
        "profile": GamificationProfileOut.model_validate(profile) if profile else None,
        "active_boss": _to_quest_out(active_boss) if active_boss else None,
        "recent_sessions": [FocusSessionOut.model_validate(s) for s in reversed(recent_sessions)],
    }


# ── Dashboard, Quests, Boss & Guilt-Free Time Vault ──────────────────────────

@app.get(
    "/api/v1/dashboard/summary",
    tags=["Dashboard"],
    dependencies=[rate_limit_dependency("api", lambda: get_settings().rate_limit_api_per_min)],
)
def get_dashboard_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    today = datetime.now(timezone.utc).date()
    ensure_default_quests_and_boss(db, current_user.user_id, today)
    db.commit()

    profile = db.get(GamificationProfile, current_user.user_id)
    if profile is None:
        profile = GamificationProfile(user_id=current_user.user_id)
        db.add(profile)
        db.commit()

    start_14d = datetime.combine(today - timedelta(days=13), datetime.min.time(), tzinfo=timezone.utc)
    sessions = (
        db.query(FocusSession)
        .filter(FocusSession.user_id == current_user.user_id, FocusSession.start_time >= start_14d)
        .order_by(FocusSession.start_time.asc())
        .all()
    )

    by_date: dict[date, list[FocusSession]] = {}
    for s in sessions:
        by_date.setdefault(s.start_time.date(), []).append(s)

    days = []
    running_xp = 0
    for offset in range(13, -1, -1):
        d = today - timedelta(days=offset)
        day_sessions = by_date.get(d, [])
        cat_mins = {"Deep work": 0.0, "Communication": 0.0, "Learning": 0.0, "Distraction": 0.0}
        total_mins = 0.0
        switches = 0
        day_xp = 0
        for s in day_sessions:
            if s.primary_category in cat_mins:
                cat_mins[s.primary_category] += s.active_mins
            total_mins += s.active_mins
            switches += s.switch_count
            day_xp += s.xp_earned
        running_xp += day_xp
        focus_mins = round(cat_mins["Deep work"] + cat_mins["Learning"], 1)
        avg_score = (
            int(round(sum(s.focus_score for s in day_sessions) / len(day_sessions)))
            if day_sessions
            else 0
        )
        days.append(
            {
                "date": d.isoformat(),
                "categoryMinutes": {k: round(v, 1) for k, v in cat_mins.items()},
                "totalMinutes": round(total_mins, 1),
                "focusMinutes": focus_mins,
                "contextSwitches": switches,
                "focusScore": avg_score,
                "xpEarned": day_xp,
                "totalXPSoFar": running_xp,
            }
        )

    quests = (
        db.query(QuestOrBoss)
        .filter(QuestOrBoss.user_id == current_user.user_id)
        .all()
    )
    daily_quests = [_to_quest_out(q) for q in quests if q.kind == "daily_quest" and q.quest_date == today]
    weekly_quest = next((_to_quest_out(q) for q in quests if q.kind == "weekly_quest"), None)
    boss = next((_to_quest_out(q) for q in quests if q.kind == "boss" and q.status == "active"), None)

    return {
        "totalXP": profile.total_xp,
        "level": profile.level,
        "xpInLevel": profile.xp_in_level,
        "xpNeeded": profile.xp_needed,
        "streak": profile.current_streak,
        "longestStreak": profile.longest_streak,
        "sparks": profile.sparks,
        "freezeTokens": profile.freeze_tokens,
        "guiltFreeVaultMins": profile.guilt_free_vault_mins,
        "breakActiveUntil": profile.break_active_until,
        "days": days,
        "quests": {
            "daily": daily_quests,
            "weekly": weekly_quest,
        },
        "boss": boss,
    }


@app.get("/api/v1/quests", response_model=list[QuestOut], tags=["Gamification"])
def list_quests_and_bosses(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[QuestOut]:
    ensure_default_quests_and_boss(db, current_user.user_id, datetime.now(timezone.utc).date())
    db.commit()
    rows = (
        db.query(QuestOrBoss)
        .filter(QuestOrBoss.user_id == current_user.user_id)
        .order_by(QuestOrBoss.created_at.desc())
        .all()
    )
    return [_to_quest_out(r) for r in rows]


@app.post("/api/v1/boss", response_model=QuestOut, status_code=status.HTTP_201_CREATED, tags=["Gamification"])
def create_boss_fight(
    payload: BossCreateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> QuestOut:
    # Archive previous active boss before spawning the new deadline raid.
    active_bosses = (
        db.query(QuestOrBoss)
        .filter(
            QuestOrBoss.user_id == current_user.user_id,
            QuestOrBoss.kind == "boss",
            QuestOrBoss.status == "active",
        )
        .all()
    )
    for b in active_bosses:
        b.status = "expired"

    boss = QuestOrBoss(
        user_id=current_user.user_id,
        kind="boss",
        title=payload.title,
        description=f"Deadline Boss Fight ({payload.target_mins} mins deep work)",
        difficulty="boss",
        target_mins=payload.target_mins,
        current_hp=payload.target_mins,
        max_hp=payload.target_mins,
        xp_reward=max(200, payload.target_mins * 2),
        sparks_reward=max(20, payload.target_mins // 4),
        deadline=payload.deadline,
    )
    db.add(boss)
    db.flush()

    profile = db.get(GamificationProfile, current_user.user_id)
    if profile is not None:
        profile.active_boss_id = boss.id

    db.commit()
    db.refresh(boss)
    return _to_quest_out(boss)


@app.post("/api/v1/vault/break", response_model=VaultBreakOut, tags=["Gamification"])
def start_guilt_free_break(
    payload: VaultBreakIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VaultBreakOut:
    profile = db.get(GamificationProfile, current_user.user_id)
    if profile is None or profile.guilt_free_vault_mins < payload.minutes:
        available = profile.guilt_free_vault_mins if profile else 0
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Insufficient Guilt-Free Vault balance ({available}m available, {payload.minutes}m requested).",
        )

    profile.guilt_free_vault_mins -= payload.minutes
    break_until = datetime.now(timezone.utc) + timedelta(minutes=payload.minutes)
    profile.break_active_until = break_until
    db.commit()

    return VaultBreakOut(
        break_active_until=break_until,
        remaining_vault_mins=profile.guilt_free_vault_mins,
        message=f"Guilt-Free Break activated for {payload.minutes} minutes. Friction gates paused.",
    )


# ── Squad Leaderboard & Coach Insights ───────────────────────────────────────

@app.get("/api/v1/squad/leaderboard", response_model=SquadLeaderboardOut, tags=["Squad"])
def get_squad_leaderboard(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SquadLeaderboardOut:
    week_ago = datetime.now(timezone.utc) - timedelta(days=7)
    users = db.query(User).all()
    members: list[SquadMemberOut] = []
    coop_total_mins = 0.0

    for u in users:
        sessions = (
            db.query(FocusSession)
            .filter(FocusSession.user_id == u.user_id, FocusSession.start_time >= week_ago)
            .all()
        )
        focused = sum(s.deep_work_mins for s in sessions if not s.is_fake_work)
        coop_total_mins += focused
        weekly_target = max(1, u.daily_goal_mins * 5)
        goal_pct = min(100, int(round((focused / weekly_target) * 100)))
        members.append(
            SquadMemberOut(
                username=u.username,
                avatar=u.avatar,
                role=u.role,
                goal_pct=goal_pct,
                is_you=(u.user_id == current_user.user_id),
            )
        )

    members.sort(key=lambda m: m.goal_pct, reverse=True)
    return SquadLeaderboardOut(
        members=members,
        coop_boss_name="Sprint Dragon",
        coop_boss_progress_mins=int(round(coop_total_mins)),
        coop_boss_max_mins=600,
    )


@app.get("/api/v1/insights/coach", response_model=list[CoachInsightOut], tags=["Insights"])
def get_coach_insights(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CoachInsightOut]:
    rows = (
        db.query(CoachInsight)
        .filter(CoachInsight.user_id == current_user.user_id)
        .order_by(CoachInsight.created_at.desc())
        .limit(14)
        .all()
    )
    return [CoachInsightOut.model_validate(r) for r in rows]
