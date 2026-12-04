"""Focus Score Engine, Anti-'Fake Work' detector, and Predictive Fatigue Engine."""

from dataclasses import dataclass
from datetime import datetime
from typing import Iterable


FAKE_WORK_IDLE_THRESHOLD_SEC = 120
FAKE_WORK_CADENCE_THRESHOLD = 0.08
FATIGUE_DROP_RATIO = 0.25
FATIGUE_SWITCH_RATE_PER_MIN = 6.0


@dataclass(frozen=True)
class TelemetryPoint:
    """Normalized telemetry event slice consumed by the Focus Score Engine."""

    timestamp: datetime
    category: str
    duration_sec: int
    idle_sec: int
    input_cadence_score: float
    tab_switches: int
    intentional: bool = False


@dataclass(frozen=True)
class WindowFocusResult:
    """Computed metrics for a single 5-minute or session window."""

    focus_score: int
    e_active: float
    r_work: float
    p_switch: float
    total_sec: int
    active_sec: int
    deep_work_sec: int
    context_switches: int
    avg_cadence: float
    is_fake_work: bool
    flow_integrity: int


def is_productive_category(category: str) -> bool:
    """Return True if the category contributes toward deep/focused work ratio."""
    return category in ("Deep work", "Learning")


def detect_fake_work(
    total_sec: int,
    idle_sec: int,
    avg_cadence: float,
    primary_category: str,
) -> bool:
    """
    Detect 'fake work' where an IDE/PDF tab stays open with zero genuine interaction.

    Flags a window as passive/idle when idle time >= 120s OR active duration has
    near-zero keyboard/mouse cadence (< 0.08) for a nominally productive window.
    """
    if total_sec <= 0:
        return True
    if idle_sec >= FAKE_WORK_IDLE_THRESHOLD_SEC and (idle_sec / total_sec) >= 0.65:
        return True
    if is_productive_category(primary_category) and total_sec >= 120 and avg_cadence < FAKE_WORK_CADENCE_THRESHOLD:
        return True
    return False


def compute_window_focus_score(events: Iterable[TelemetryPoint]) -> WindowFocusResult:
    """
    Compute the 0-100 Focus Score for a telemetry window using the Track C formula:

        Focus Score = 100 * (0.5 * E_active + 0.3 * R_work + 0.2 * (1 - P_switch))

    where:
        E_active = 1 - (idle_sec / total_sec)
        R_work   = deep_work_sec / total_sec
        P_switch = min(1, context_switches / 10)
    """
    pts = list(events)
    if not pts:
        return WindowFocusResult(
            focus_score=0,
            e_active=0.0,
            r_work=0.0,
            p_switch=0.0,
            total_sec=0,
            active_sec=0,
            deep_work_sec=0,
            context_switches=0,
            avg_cadence=0.0,
            is_fake_work=True,
            flow_integrity=0,
        )

    total_sec = sum(max(0, p.duration_sec) for p in pts)
    if total_sec <= 0:
        return WindowFocusResult(
            focus_score=0,
            e_active=0.0,
            r_work=0.0,
            p_switch=1.0,
            total_sec=0,
            active_sec=0,
            deep_work_sec=0,
            context_switches=0,
            avg_cadence=0.0,
            is_fake_work=True,
            flow_integrity=0,
        )

    idle_sec = sum(min(p.duration_sec, max(0, p.idle_sec)) for p in pts)
    active_sec = max(0, total_sec - idle_sec)

    deep_work_sec = sum(
        max(0, p.duration_sec - p.idle_sec)
        for p in pts
        if is_productive_category(p.category)
    )

    # Count both intra-event tab switches and category transitions between consecutive events.
    tab_switches = sum(max(0, p.tab_switches) for p in pts)
    category_transitions = sum(
        1 for i in range(1, len(pts)) if pts[i].category != pts[i - 1].category
    )
    context_switches = tab_switches + category_transitions

    weighted_cadence = sum(p.input_cadence_score * p.duration_sec for p in pts) / total_sec

    category_durations: dict[str, int] = {}
    for p in pts:
        category_durations[p.category] = category_durations.get(p.category, 0) + p.duration_sec
    primary_category = max(category_durations, key=lambda k: category_durations[k])

    fake_work = detect_fake_work(total_sec, idle_sec, weighted_cadence, primary_category)

    e_active = max(0.0, min(1.0, 1.0 - (idle_sec / total_sec)))
    r_work = max(0.0, min(1.0, deep_work_sec / total_sec))
    p_switch = min(1.0, context_switches / 10.0)

    raw_score = 100.0 * (0.5 * e_active + 0.3 * r_work + 0.2 * (1.0 - p_switch))
    if fake_work:
        # Cap passive/fake work windows so idle open tabs never masquerade as deep focus.
        raw_score = min(raw_score, 25.0)

    focus_score = int(round(max(0.0, min(100.0, raw_score))))
    flow_integrity = int(round(max(0.0, min(100.0, (1.0 - p_switch) * 100.0 * e_active))))

    return WindowFocusResult(
        focus_score=focus_score,
        e_active=round(e_active, 4),
        r_work=round(r_work, 4),
        p_switch=round(p_switch, 4),
        total_sec=total_sec,
        active_sec=active_sec,
        deep_work_sec=deep_work_sec,
        context_switches=context_switches,
        avg_cadence=round(weighted_cadence, 4),
        is_fake_work=fake_work,
        flow_integrity=flow_integrity,
    )


def focus_multiplier(session_minutes: float, context_switches_per_hour: float) -> float:
    """
    Focus multiplier (0.5 - 2.0) aligned with frontend src/lib/gamification.js.
    Longer uninterrupted sessions earn higher multipliers; rapid switching penalizes it.
    """
    length_bonus = min(max(0.0, session_minutes) / 45.0, 1.0)
    switch_penalty = max(0.0, 1.0 - max(0.0, context_switches_per_hour) * 0.1)
    return round(max(0.5, min(2.0, 0.5 + length_bonus + switch_penalty * 0.5)), 4)


def detect_fatigue_burnout(
    baseline_focus_score: float,
    rolling_15m_focus_score: float,
    rolling_15m_switches: int,
    rolling_15m_minutes: float,
) -> tuple[bool, str | None]:
    """
    Rolling 15-minute Fatigue / Burnout Trigger Heuristic:
    Triggers when Focus Score drops by >25% vs session baseline AND
    context-switch rate exceeds 6 switches/min.
    """
    if baseline_focus_score <= 0 or rolling_15m_minutes <= 0:
        return False, None

    drop_ratio = (baseline_focus_score - rolling_15m_focus_score) / baseline_focus_score
    switch_rate_per_min = rolling_15m_switches / rolling_15m_minutes

    if drop_ratio > FATIGUE_DROP_RATIO and switch_rate_per_min > FATIGUE_SWITCH_RATE_PER_MIN:
        drop_pct = int(round(drop_ratio * 100))
        msg = (
            f"Fatigue alert: Focus dropped {drop_pct}% with {switch_rate_per_min:.1f} "
            "context switches/min. Take a 10-min Guilt-Free Break before burnout hits."
        )
        return True, msg

    return False, None
