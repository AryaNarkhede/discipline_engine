"""Tests for OS Activity Agent polling, anti-fake-work, Focus Score, and Fatigue alerts."""

from datetime import datetime, timedelta, timezone

from local_core.metrics import (
    TelemetrySlice,
    compute_window_focus_score,
    detect_fatigue_burnout,
    update_flow_integrity,
)
from local_core.os_agent import ForegroundSnapshot, OSActivityAgent
from local_core.storage import LocalCoreStorage


def test_focus_score_and_anti_fake_work():
    now = datetime.now(timezone.utc)
    focused = [
        TelemetrySlice(
            timestamp=now - timedelta(minutes=2),
            category="deep_work",
            duration_sec=120,
            idle_sec=0,
            input_cadence_score=0.9,
            tab_switches=0,
        )
    ]
    score, fake = compute_window_focus_score(focused)
    assert score == 100
    assert fake is False

    # Leaving IDE open with near-zero cadence -> capped <= 25 and flagged as fake work
    fake_slices = [
        TelemetrySlice(
            timestamp=now - timedelta(minutes=3),
            category="deep_work",
            duration_sec=180,
            idle_sec=150,
            input_cadence_score=0.02,
            tab_switches=0,
        )
    ]
    f_score, is_fake = compute_window_focus_score(fake_slices)
    assert is_fake is True
    assert f_score <= 25


def test_flow_integrity_and_fatigue_burnout():
    flow = update_flow_integrity(
        100,
        previous_category="deep_work",
        current_category="distraction",
        switched_context=True,
        elapsed_sec=60,
        is_fake_work=False,
    )
    assert flow < 80

    now = datetime.now(timezone.utc)
    # Early 20-min baseline: solid deep work (100 score)
    slices = [
        TelemetrySlice(
            timestamp=now - timedelta(minutes=45 - i * 5),
            category="deep_work",
            duration_sec=300,
            idle_sec=0,
            input_cadence_score=0.9,
            tab_switches=0,
        )
        for i in range(4)
    ]
    # Recent 15-min rolling window: rapid thrashing (>6 switches/min) + distractions
    for i in range(6):
        slices.append(
            TelemetrySlice(
                timestamp=now - timedelta(minutes=12 - i * 2),
                category="distraction" if i % 2 == 0 else "shallow",
                duration_sec=120,
                idle_sec=20,
                input_cadence_score=0.4,
                tab_switches=18,
            )
        )
    flagged, msg = detect_fatigue_burnout(slices, now=now)
    assert flagged is True
    assert msg is not None and "Fatigue alert" in msg


def test_os_agent_polling_context_switch_and_title_privacy():
    storage = LocalCoreStorage(":memory:")
    agent = OSActivityAgent(storage, poll_interval_sec=2.0, flush_interval_sec=10)
    t0 = datetime(2026, 12, 5, 10, 0, 0, tzinfo=timezone.utc)

    # 3 active polls in VS Code (HID tick advances)
    for step in range(3):
        agent.step(
            ForegroundSnapshot(
                timestamp=t0 + timedelta(seconds=step * 2),
                app_name=r"C:\Users\anura\AppData\Local\Programs\Microsoft VS Code\Code.exe",
                window_title="secret_token=sk-1234567890abcdef - focus.py - Visual Studio Code",
                idle_sec=0,
                last_input_tick=1000 + step * 500,
            )
        )

    # Switch to Chrome Reddit -> flushes previous VS Code window
    flushed = agent.step(
        ForegroundSnapshot(
            timestamp=t0 + timedelta(seconds=6),
            app_name="chrome.exe",
            window_title="Reddit - Dive into anything - Google Chrome",
            idle_sec=0,
            last_input_tick=3000,
        )
    )
    assert flushed is not None
    assert flushed["app_name"] == "Code.exe"
    assert flushed["category"] == "deep_work"
    assert flushed["input_cadence_score"] == 1.0
    assert "window_title" not in flushed

    # Flush current Chrome Reddit window explicitly
    flushed_chrome = agent.flush(end_time=t0 + timedelta(seconds=16))
    assert flushed_chrome is not None
    assert flushed_chrome["domain"] == "reddit.com"
    assert flushed_chrome["category"] == "distraction"
    assert flushed_chrome["tab_switches"] == 1

    unsynced = storage.get_unsynced_events()
    assert len(unsynced) == 2
    assert all("sk-1234567890abcdef" not in (ev.domain or "") for ev in unsynced)

    # Paused mode suppresses OS polling
    storage.update_rules(paused=True)
    assert (
        agent.step(
            ForegroundSnapshot(
                timestamp=t0 + timedelta(seconds=20),
                app_name="Code.exe",
                window_title="main.py - Visual Studio Code",
                idle_sec=0,
                last_input_tick=5000,
            )
        )
        is None
    )
    storage.close()
