"""Part 3 Tests — Gamification rules, Guilt-Free Vault, Quests, Boss HP, and Worker pipeline."""

from datetime import datetime, timedelta, timezone

from sqlalchemy import create_engine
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
from backend.engines.gamification import (
    calc_boss_hp_delta,
    calc_vault_minutes_earned,
    calc_xp,
    fatigue_factor,
    level_from_total_xp,
    should_streak_count,
    xp_to_next,
)
from backend.workers.gamification_worker import process_user_telemetry, run_worker_cycle


def test_xp_level_and_fatigue_formulas_match_spec():
    assert fatigue_factor(2.0) == 1.0
    assert fatigue_factor(5.0) == 0.5
    assert fatigue_factor(7.0) == 0.0

    # Deep work with intentional bonus (1.25x) and focus_mult 1.5
    xp = calc_xp(20, focus_mult=1.5, category="Deep work", intentional=True, active_hours_today=1.0)
    assert xp == round(20 * 1.5 * 1.0 * 1.25 * 1.0)

    # Distraction and fake work always yield 0 XP
    assert calc_xp(30, category="Distraction") == 0
    assert calc_xp(30, category="Deep work", is_fake_work=True) == 0

    assert xp_to_next(1) == 100
    lvl = level_from_total_xp(150)
    assert lvl.level == 2
    assert lvl.xp_in_level == 50

    assert should_streak_count(60, 100) is True
    assert should_streak_count(59, 100) is False

    assert calc_vault_minutes_earned(25, focus_score=80, is_fake_work=False) == 5
    assert calc_vault_minutes_earned(25, focus_score=50, is_fake_work=False) == 0
    assert calc_boss_hp_delta(20, focus_score=90, switch_count=0) == -25


def test_worker_processes_telemetry_updates_xp_vault_quests_and_boss():
    eng = create_engine("sqlite:///:memory:", future=True)
    Base.metadata.create_all(bind=eng)
    Session = sessionmaker(bind=eng, future=True)

    with Session() as db:
        user = User(username="arun", email="arun@example.com", password_hash="hashed")
        db.add(user)
        db.flush()
        db.add(GamificationProfile(user_id=user.user_id))

        t0 = datetime(2026, 12, 4, 10, 0, tzinfo=timezone.utc)
        # 8 five-minute deep work blocks = 40 mins verified deep work (>= 36m streak threshold)
        for i in range(8):
            db.add(
                TelemetryEvent(
                    time=t0 + timedelta(minutes=i * 5),
                    user_id=user.user_id,
                    source="os_agent",
                    app_name="Code.exe",
                    domain=None,
                    category="Deep work",
                    duration_sec=300,
                    idle_sec=0,
                    input_cadence_score=0.9,
                    tab_switches=0,
                    intentional=True,
                )
            )
        # Plus 1 five-minute fake-work block that should yield 0 XP and 0 vault mins
        db.add(
            TelemetryEvent(
                time=t0 + timedelta(minutes=40),
                user_id=user.user_id,
                source="browser_ext",
                app_name="chrome.exe",
                domain="docs.python.org",
                category="Learning",
                duration_sec=300,
                idle_sec=280,
                input_cadence_score=0.0,
                tab_switches=0,
            )
        )
        db.commit()

        result = process_user_telemetry(db, user.user_id)
        assert result.events_processed == 9
        assert result.sessions_created == 9
        assert result.xp_awarded > 0

        profile = db.get(GamificationProfile, user.user_id)
        assert profile.total_xp == result.xp_awarded
        assert profile.guilt_free_vault_mins == 8  # 1 vault min per 5-min deep work block * 8
        assert profile.current_streak == 1

        # Morning Focus (25 min target) should be completed
        morning_q = (
            db.query(QuestOrBoss)
            .filter_by(user_id=user.user_id, title="Morning Focus")
            .one()
        )
        assert morning_q.status == "completed"

        # Boss took critical damage (5*1.25 -> 6 HP per block * 6 = 36 HP)
        boss = db.query(QuestOrBoss).filter_by(user_id=user.user_id, kind="boss").one()
        assert boss.current_hp < boss.max_hp

        # Fake work session logged with 0 XP
        fake_sessions = db.query(FocusSession).filter_by(user_id=user.user_id, is_fake_work=True).all()
        assert len(fake_sessions) == 1
        assert fake_sessions[0].xp_earned == 0

        # Coach insight recorded
        assert db.query(CoachInsight).filter_by(user_id=user.user_id).count() == 1

        # Re-running worker cycle is idempotent when no new events arrive
        second_run = run_worker_cycle(db)
        assert second_run.events_processed == 0
