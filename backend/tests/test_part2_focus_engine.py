"""Part 2 Tests — Focus Score formula, anti-fake-work detection, and fatigue triggers."""

from datetime import datetime, timedelta, timezone

from backend.engines.focus_engine import (
    TelemetryPoint,
    compute_window_focus_score,
    detect_fatigue_burnout,
    focus_multiplier,
)
from backend.engines.sessionizer import sessionize_telemetry


def test_focus_score_formula_deep_work_window():
    t0 = datetime(2026, 12, 4, 10, 0, tzinfo=timezone.utc)
    pts = [
        TelemetryPoint(
            timestamp=t0,
            category="Deep work",
            duration_sec=300,
            idle_sec=0,
            input_cadence_score=0.9,
            tab_switches=0,
        )
    ]
    res = compute_window_focus_score(pts)
    # E_active=1.0 (50), R_work=1.0 (30), P_switch=0.0 -> 1-P_switch=1.0 (20) => 100
    assert res.focus_score == 100
    assert res.is_fake_work is False
    assert res.flow_integrity == 100


def test_anti_fake_work_caps_idle_or_zero_cadence_sessions():
    t0 = datetime(2026, 12, 4, 10, 0, tzinfo=timezone.utc)
    # User leaves PDF open for 5 minutes with zero mouse/keyboard activity
    pts = [
        TelemetryPoint(
            timestamp=t0,
            category="Learning",
            duration_sec=300,
            idle_sec=260,
            input_cadence_score=0.01,
            tab_switches=0,
        )
    ]
    res = compute_window_focus_score(pts)
    assert res.is_fake_work is True
    assert res.focus_score <= 25


def test_anti_fake_work_detects_zero_cadence_even_without_os_idle():
    t0 = datetime(2026, 12, 4, 10, 0, tzinfo=timezone.utc)
    pts = [
        TelemetryPoint(
            timestamp=t0,
            category="Deep work",
            duration_sec=240,
            idle_sec=10,
            input_cadence_score=0.02,
            tab_switches=0,
        )
    ]
    res = compute_window_focus_score(pts)
    assert res.is_fake_work is True
    assert res.focus_score <= 25


def test_focus_multiplier_bounds():
    assert focus_multiplier(45, 0) == 2.0
    assert focus_multiplier(0, 20) == 0.5


def test_fatigue_burnout_trigger_heuristic():
    flagged, msg = detect_fatigue_burnout(
        baseline_focus_score=90,
        rolling_15m_focus_score=55,  # >25% drop
        rolling_15m_switches=105,     # 7 switches/min (> 6/min)
        rolling_15m_minutes=15.0,
    )
    assert flagged is True
    assert msg is not None
    assert "Fatigue alert" in msg

    ok_flagged, ok_msg = detect_fatigue_burnout(
        baseline_focus_score=90,
        rolling_15m_focus_score=80,
        rolling_15m_switches=30,
        rolling_15m_minutes=15.0,
    )
    assert ok_flagged is False
    assert ok_msg is None


def test_sessionizer_buckets_into_five_minute_windows_and_flags_fatigue():
    t0 = datetime(2026, 12, 4, 9, 0, tzinfo=timezone.utc)
    pts = [
        # Window 1 (09:00): solid deep work (baseline ~100)
        TelemetryPoint(t0, "Deep work", 300, 0, 0.9, 0, intentional=True),
        # Window 2 (09:05): fragmented distraction + heavy tab switching
        TelemetryPoint(t0 + timedelta(minutes=5), "Distraction", 150, 30, 0.4, 25),
        TelemetryPoint(t0 + timedelta(minutes=7, seconds=30), "Communication", 150, 20, 0.5, 25),
        # Window 3 (09:10): heavy fragmentation continues
        TelemetryPoint(t0 + timedelta(minutes=10), "Distraction", 300, 60, 0.3, 60),
    ]
    sessions = sessionize_telemetry(pts, baseline_focus_score=95.0)
    assert len(sessions) == 3
    assert sessions[0].focus_score == 100
    assert sessions[0].intentional is True
    assert sessions[-1].fatigue_flagged is True
