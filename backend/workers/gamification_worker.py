"""Gamification & Sessionization Worker — turns raw telemetry into XP, Quests, Boss HP & Insights."""

import argparse
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
import time

from sqlalchemy import func
from sqlalchemy.orm import Session

from backend.db.database import SessionLocal, init_db
from backend.db.orm_models import (
    CoachInsight,
    FocusSession,
    GamificationProfile,
    QuestOrBoss,
    TelemetryEvent,
)
from backend.engines.focus_engine import TelemetryPoint, focus_multiplier
from backend.engines.gamification import (
    DEFAULT_BOSS_MAX_HP,
    calc_boss_hp_delta,
    calc_vault_minutes_earned,
    calc_xp,
    compute_median,
    level_from_total_xp,
    should_streak_count,
)
from backend.engines.sessionizer import sessionize_telemetry


@dataclass(frozen=True)
class WorkerCycleResult:
    users_processed: int
    events_processed: int
    sessions_created: int
    xp_awarded: int
    fatigue_alert: str | None


def ensure_default_quests_and_boss(db: Session, user_id: str, today: date) -> None:
    """Ensure active daily/weekly quests and an active Boss Fight exist for the user."""
    existing_daily = (
        db.query(QuestOrBoss)
        .filter(
            QuestOrBoss.user_id == user_id,
            QuestOrBoss.kind == "daily_quest",
            QuestOrBoss.quest_date == today,
        )
        .count()
    )
    if existing_daily == 0:
        db.add_all(
            [
                QuestOrBoss(
                    user_id=user_id,
                    kind="daily_quest",
                    title="Morning Focus",
                    description="Complete a 25-minute focus session before noon",
                    difficulty="easy",
                    target_mins=25,
                    xp_reward=50,
                    sparks_reward=5,
                    quest_date=today,
                ),
                QuestOrBoss(
                    user_id=user_id,
                    kind="daily_quest",
                    title="Deep Dive",
                    description="Two 45-minute deep work blocks",
                    difficulty="medium",
                    target_mins=90,
                    xp_reward=120,
                    sparks_reward=15,
                    quest_date=today,
                ),
                QuestOrBoss(
                    user_id=user_id,
                    kind="daily_quest",
                    title="Distraction-Free Streak",
                    description="Keep distraction time under 15 minutes today",
                    difficulty="stretch",
                    target_mins=15,
                    xp_reward=200,
                    sparks_reward=25,
                    quest_date=today,
                ),
            ]
        )

    existing_weekly = (
        db.query(QuestOrBoss)
        .filter(
            QuestOrBoss.user_id == user_id,
            QuestOrBoss.kind == "weekly_quest",
            QuestOrBoss.status == "active",
        )
        .count()
    )
    if existing_weekly == 0:
        db.add(
            QuestOrBoss(
                user_id=user_id,
                kind="weekly_quest",
                title="Consistency Champion",
                description="Maintain a focus score above 60 across 5 sessions this week",
                difficulty="stretch",
                target_mins=300,
                xp_reward=500,
                sparks_reward=50,
                quest_date=today,
            )
        )

    existing_boss = (
        db.query(QuestOrBoss)
        .filter(
            QuestOrBoss.user_id == user_id,
            QuestOrBoss.kind == "boss",
            QuestOrBoss.status == "active",
        )
        .first()
    )
    if existing_boss is None:
        boss = QuestOrBoss(
            user_id=user_id,
            kind="boss",
            title="Ship the Dashboard",
            description="Defeat your milestone through verified deep work",
            difficulty="boss",
            target_mins=DEFAULT_BOSS_MAX_HP,
            current_hp=DEFAULT_BOSS_MAX_HP,
            max_hp=DEFAULT_BOSS_MAX_HP,
            xp_reward=300,
            sparks_reward=30,
        )
        db.add(boss)
        db.flush()
        profile = db.get(GamificationProfile, user_id)
        if profile is not None:
            profile.active_boss_id = boss.id


def _get_or_create_profile(db: Session, user_id: str) -> GamificationProfile:
    profile = db.get(GamificationProfile, user_id)
    if profile is None:
        profile = GamificationProfile(user_id=user_id)
        db.add(profile)
        db.flush()
    return profile


def _update_quests_and_boss(
    db: Session,
    user_id: str,
    profile: GamificationProfile,
    today: date,
    today_focus_mins: float,
    today_distraction_mins: float,
    session_hp_delta: int,
    high_focus_mins: float,
) -> int:
    """Update quest progress & boss HP, returning bonus XP earned from completions."""
    bonus_xp = 0

    daily_quests = (
        db.query(QuestOrBoss)
        .filter(
            QuestOrBoss.user_id == user_id,
            QuestOrBoss.kind == "daily_quest",
            QuestOrBoss.quest_date == today,
        )
        .all()
    )
    for q in daily_quests:
        if q.status != "active":
            continue
        if q.title == "Distraction-Free Streak":
            q.progress_mins = max(0.0, float(q.target_mins) - today_distraction_mins)
            # Only award at end/meaningful focus (>= 25m focused with <= 15m distraction)
            completed = today_focus_mins >= 25.0 and today_distraction_mins <= q.target_mins
        else:
            q.progress_mins = min(float(q.target_mins), today_focus_mins)
            completed = today_focus_mins >= q.target_mins

        if completed:
            q.status = "completed"
            bonus_xp += q.xp_reward
            profile.sparks += q.sparks_reward

    weekly_quests = (
        db.query(QuestOrBoss)
        .filter(
            QuestOrBoss.user_id == user_id,
            QuestOrBoss.kind == "weekly_quest",
            QuestOrBoss.status == "active",
        )
        .all()
    )
    for wq in weekly_quests:
        wq.progress_mins = min(float(wq.target_mins), wq.progress_mins + high_focus_mins)
        if wq.progress_mins >= wq.target_mins:
            wq.status = "completed"
            bonus_xp += wq.xp_reward
            profile.sparks += wq.sparks_reward

    boss = (
        db.query(QuestOrBoss)
        .filter(
            QuestOrBoss.user_id == user_id,
            QuestOrBoss.kind == "boss",
            QuestOrBoss.status == "active",
        )
        .first()
    )
    if boss is not None and session_hp_delta != 0:
        boss.current_hp = max(0, min(boss.max_hp, boss.current_hp + session_hp_delta))
        boss.progress_mins = float(boss.max_hp - boss.current_hp)
        if boss.current_hp <= 0:
            boss.status = "defeated"
            bonus_xp += boss.xp_reward
            profile.sparks += boss.sparks_reward
            profile.guilt_free_vault_mins += 15  # Victory vault bonus

    return bonus_xp


def _update_streak(db: Session, user_id: str, profile: GamificationProfile, today: date, today_focus_mins: float) -> None:
    """Update streak using trailing 14-day median focus minutes."""
    cutoff = datetime.combine(today - timedelta(days=14), datetime.min.time(), tzinfo=timezone.utc)
    today_start = datetime.combine(today, datetime.min.time(), tzinfo=timezone.utc)

    past_sessions = (
        db.query(FocusSession)
        .filter(
            FocusSession.user_id == user_id,
            FocusSession.start_time >= cutoff,
            FocusSession.start_time < today_start,
        )
        .all()
    )
    by_day: dict[date, float] = {}
    for sess in past_sessions:
        d = sess.start_time.date()
        by_day[d] = by_day.get(d, 0.0) + sess.deep_work_mins

    trailing_median = compute_median(list(by_day.values()))
    if should_streak_count(today_focus_mins, trailing_median):
        if profile.last_active_date is None:
            profile.current_streak = 1
        elif profile.last_active_date == today:
            profile.current_streak = max(1, profile.current_streak)
        elif profile.last_active_date == today - timedelta(days=1):
            profile.current_streak += 1
        else:
            profile.current_streak = 1
        profile.last_active_date = today
        profile.longest_streak = max(profile.longest_streak, profile.current_streak)


def process_user_telemetry(db: Session, user_id: str) -> WorkerCycleResult:
    """Sessionize unprocessed telemetry for `user_id` and update XP, Vault, Quests, and Boss HP."""
    unprocessed = (
        db.query(TelemetryEvent)
        .filter(TelemetryEvent.user_id == user_id, TelemetryEvent.processed.is_(False))
        .order_by(TelemetryEvent.time.asc())
        .all()
    )
    if not unprocessed:
        return WorkerCycleResult(0, 0, 0, 0, None)

    profile = _get_or_create_profile(db, user_id)
    today = unprocessed[-1].time.date()
    ensure_default_quests_and_boss(db, user_id, today)

    today_start = datetime.combine(today, datetime.min.time(), tzinfo=timezone.utc)
    prior_today_sessions = (
        db.query(FocusSession)
        .filter(FocusSession.user_id == user_id, FocusSession.start_time >= today_start)
        .all()
    )
    active_hours_today = sum(s.active_mins for s in prior_today_sessions) / 60.0
    baseline_score: float | None = None
    if prior_today_sessions:
        early = prior_today_sessions[:4]
        baseline_score = sum(s.focus_score for s in early) / len(early)

    points = [
        TelemetryPoint(
            timestamp=ev.time,
            category=ev.category,
            duration_sec=ev.duration_sec,
            idle_sec=ev.idle_sec,
            input_cadence_score=ev.input_cadence_score,
            tab_switches=ev.tab_switches,
            intentional=ev.intentional,
        )
        for ev in unprocessed
    ]

    blocks = sessionize_telemetry(points, baseline_focus_score=baseline_score)

    total_xp_awarded = 0
    total_boss_hp_delta = 0
    high_focus_mins = 0.0
    latest_fatigue_alert: str | None = None

    for block in blocks:
        switches_per_hour = (
            block.switch_count / (block.total_mins / 60.0) if block.total_mins > 0 else 0.0
        )
        fm = focus_multiplier(block.total_mins, switches_per_hour)
        xp = calc_xp(
            active_minutes=block.active_mins,
            focus_mult=fm,
            category=block.primary_category,
            intentional=block.intentional,
            active_hours_today=active_hours_today,
            is_fake_work=block.is_fake_work,
        )
        vault_mins = calc_vault_minutes_earned(
            deep_work_mins=block.deep_work_mins,
            focus_score=block.focus_score,
            is_fake_work=block.is_fake_work,
        )

        db.add(
            FocusSession(
                user_id=user_id,
                start_time=block.start_time,
                end_time=block.end_time,
                primary_category=block.primary_category,
                focus_score=block.focus_score,
                deep_work_mins=block.deep_work_mins,
                active_mins=block.active_mins,
                switch_count=block.switch_count,
                is_fake_work=block.is_fake_work,
                fatigue_flagged=block.fatigue_flagged,
                xp_earned=xp,
                vault_mins_earned=vault_mins,
            )
        )

        active_hours_today += block.active_mins / 60.0
        total_xp_awarded += xp
        profile.guilt_free_vault_mins += vault_mins
        total_boss_hp_delta += calc_boss_hp_delta(
            block.deep_work_mins, block.focus_score, block.switch_count
        )
        if block.focus_score >= 60 and not block.is_fake_work:
            high_focus_mins += block.deep_work_mins
        if block.fatigue_flagged and block.fatigue_message:
            latest_fatigue_alert = block.fatigue_message

    for ev in unprocessed:
        ev.processed = True

    # Aggregate today's totals including newly added sessions.
    db.flush()
    all_today_sessions = (
        db.query(FocusSession)
        .filter(FocusSession.user_id == user_id, FocusSession.start_time >= today_start)
        .all()
    )
    today_focus_mins = sum(s.deep_work_mins for s in all_today_sessions if not s.is_fake_work)
    today_distraction_mins = sum(
        s.active_mins for s in all_today_sessions if s.primary_category == "Distraction"
    )

    quest_bonus_xp = _update_quests_and_boss(
        db=db,
        user_id=user_id,
        profile=profile,
        today=today,
        today_focus_mins=today_focus_mins,
        today_distraction_mins=today_distraction_mins,
        session_hp_delta=total_boss_hp_delta,
        high_focus_mins=high_focus_mins,
    )
    total_xp_awarded += quest_bonus_xp

    profile.total_xp += total_xp_awarded
    profile.sparks += total_xp_awarded // 10
    lvl = level_from_total_xp(profile.total_xp)
    profile.level = lvl.level
    profile.xp_in_level = lvl.xp_in_level
    profile.xp_needed = lvl.xp_needed
    profile.updated_at = datetime.now(timezone.utc)

    _update_streak(db, user_id, profile, today, today_focus_mins)

    if latest_fatigue_alert is not None or len(blocks) > 0:
        avg_score = int(round(sum(b.focus_score for b in blocks) / len(blocks)))
        fatigue_window = (
            f"{blocks[-1].start_time.strftime('%H:%M')}–{blocks[-1].end_time.strftime('%H:%M')} UTC"
            if latest_fatigue_alert
            else "None detected"
        )
        summary_text = (
            latest_fatigue_alert
            if latest_fatigue_alert
            else f"Logged {len(blocks)} session window(s) averaging Focus Score {avg_score}/100."
        )
        experiment = (
            "Take a 10-minute Guilt-Free Break now and silence chat notifications for your next sprint."
            if latest_fatigue_alert
            else "Protect your highest-scoring morning block as a 45-minute zero-switch sprint."
        )
        db.add(
            CoachInsight(
                user_id=user_id,
                date=today,
                fatigue_window=fatigue_window,
                summary_text=summary_text,
                experiment_suggestion=experiment,
                avg_focus_score=avg_score,
            )
        )

    db.commit()
    return WorkerCycleResult(
        users_processed=1,
        events_processed=len(unprocessed),
        sessions_created=len(blocks),
        xp_awarded=total_xp_awarded,
        fatigue_alert=latest_fatigue_alert,
    )


def run_worker_cycle(db: Session) -> WorkerCycleResult:
    """Process all users with pending unprocessed telemetry events."""
    pending_users = (
        db.query(func.distinct(TelemetryEvent.user_id))
        .filter(TelemetryEvent.processed.is_(False))
        .all()
    )
    total_users = 0
    total_events = 0
    total_sessions = 0
    total_xp = 0
    last_alert: str | None = None

    for (uid,) in pending_users:
        res = process_user_telemetry(db, uid)
        total_users += res.users_processed
        total_events += res.events_processed
        total_sessions += res.sessions_created
        total_xp += res.xp_awarded
        if res.fatigue_alert:
            last_alert = res.fatigue_alert

    return WorkerCycleResult(
        users_processed=total_users,
        events_processed=total_events,
        sessions_created=total_sessions,
        xp_awarded=total_xp,
        fatigue_alert=last_alert,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Discipline Engine Gamification Worker")
    parser.add_argument("--once", action="store_true", help="Run one cycle and exit")
    parser.add_argument("--interval", type=int, default=30, help="Polling interval in seconds")
    args = parser.parse_args()

    init_db()
    while True:
        with SessionLocal() as db:
            res = run_worker_cycle(db)
            if res.events_processed > 0:
                print(
                    f"[worker] users={res.users_processed} events={res.events_processed} "
                    f"sessions={res.sessions_created} xp={res.xp_awarded}"
                )
        if args.once:
            break
        time.sleep(max(1, args.interval))


if __name__ == "__main__":
    main()
