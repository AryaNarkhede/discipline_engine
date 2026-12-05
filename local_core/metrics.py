"""Real-time Focus Score, Anti-Fake-Work, Flow Integrity, and Fatigue Predictor."""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Sequence

from local_core.classifier import TelemetryCategory


FAKE_WORK_IDLE_THRESHOLD_SEC = 120
FAKE_WORK_CADENCE_THRESHOLD = 0.08
FATIGUE_DROP_RATIO = 0.25
FATIGUE_SWITCH_RATE_PER_MIN = 6.0


@dataclass(frozen=True)
class TelemetrySlice:
    """Normalized local telemetry slice used for rolling window metrics."""

    timestamp: datetime
    category: TelemetryCategory
    duration_sec: int
    idle_sec: int
    input_cadence_score: float
    tab_switches: int


@dataclass(frozen=True)
class LiveMetricsSnapshot:
    """Computed live telemetry metrics served on GET /stats/live."""

    focus_score: int
    flow_integrity: int
    is_fake_work: bool
    fatigue_flagged: bool
    fatigue_alert: str | None


def detect_fake_work(
    total_sec: int,
    idle_sec: int,
    avg_cadence: float,
    primary_category: str,
    idle_threshold_sec: int = FAKE_WORK_IDLE_THRESHOLD_SEC,
) -> bool:
    """Detect passive/idle 'fake work' windows where an app stays open without engagement."""
    if total_sec <= 0:
        return True
    if idle_sec >= idle_threshold_sec and (idle_sec / total_sec) >= 0.65:
        return True
    if (
        primary_category in ("deep_work", "Deep work", "Learning")
        and total_sec >= 120
        and avg_cadence < FAKE_WORK_CADENCE_THRESHOLD
    ):
        return True
    return False


def compute_window_focus_score(
    slices: Sequence[TelemetrySlice],
    *,
    idle_threshold_sec: int = FAKE_WORK_IDLE_THRESHOLD_SEC,
) -> tuple[int, bool]:
    """
    Compute the 0-100 Focus Score for a telemetry window:
        Focus Score = 100 * (0.5 * E_active + 0.3 * R_work + 0.2 * (1 - P_switch))
    Returns (focus_score, is_fake_work).
    """
    if not slices:
        return 100, False

    total_sec = sum(max(0, s.duration_sec) for s in slices)
    if total_sec <= 0:
        return 0, True

    idle_sec = sum(min(s.duration_sec, max(0, s.idle_sec)) for s in slices)
    deep_work_sec = sum(
        max(0, s.duration_sec - s.idle_sec)
        for s in slices
        if s.category == "deep_work"
    )
    tab_switches = sum(max(0, s.tab_switches) for s in slices)
    category_transitions = sum(
        1 for i in range(1, len(slices)) if slices[i].category != slices[i - 1].category
    )
    context_switches = tab_switches + category_transitions

    avg_cadence = sum(s.input_cadence_score * s.duration_sec for s in slices) / total_sec

    cat_durations: dict[str, int] = {}
    for s in slices:
        cat_durations[s.category] = cat_durations.get(s.category, 0) + s.duration_sec
    primary_category = max(cat_durations, key=lambda k: cat_durations[k])

    is_fake = detect_fake_work(
        total_sec,
        idle_sec,
        avg_cadence,
        primary_category,
        idle_threshold_sec=idle_threshold_sec,
    )

    e_active = max(0.0, min(1.0, 1.0 - (idle_sec / total_sec)))
    r_work = max(0.0, min(1.0, deep_work_sec / total_sec))
    p_switch = min(1.0, context_switches / 10.0)

    raw_score = 100.0 * (0.5 * e_active + 0.3 * r_work + 0.2 * (1.0 - p_switch))
    if is_fake:
        raw_score = min(raw_score, 25.0)

    return int(round(max(0.0, min(100.0, raw_score)))), is_fake


def update_flow_integrity(
    current_flow: int,
    *,
    previous_category: TelemetryCategory | None,
    current_category: TelemetryCategory,
    switched_context: bool,
    elapsed_sec: int,
    is_fake_work: bool,
) -> int:
    """Update the 0-100 Attention Residue / Flow Integrity meter."""
    nxt = float(current_flow)
    if switched_context:
        if previous_category == "deep_work" and current_category == "distraction":
            nxt -= 14.0
        elif previous_category is not None and previous_category != current_category:
            nxt -= 7.0
        else:
            nxt -= 2.0

    if is_fake_work:
        nxt -= 4.0
    elif current_category == "deep_work" and not switched_context:
        nxt += (max(0, elapsed_sec) / 60.0) * 6.0
    elif current_category == "distraction":
        nxt -= (max(0, elapsed_sec) / 60.0) * 10.0

    return int(round(max(0.0, min(100.0, nxt))))


def detect_fatigue_burnout(
    today_slices: Sequence[TelemetrySlice],
    now: datetime | None = None,
    *,
    idle_threshold_sec: int = FAKE_WORK_IDLE_THRESHOLD_SEC,
) -> tuple[bool, str | None]:
    """
    Trigger a predictive fatigue nudge when over the rolling 15-minute window:
    - Focus Score drops > 25% vs the earliest 20 minutes of today's session, AND
    - Context-switch rate exceeds 6 switches/min.
    """
    if len(today_slices) < 2:
        return False, None

    ref_now = now or datetime.now(timezone.utc)
    ordered = sorted(today_slices, key=lambda s: s.timestamp)
    first_ts = ordered[0].timestamp
    baseline_cutoff = first_ts + timedelta(minutes=20)
    baseline_slices = [s for s in ordered if s.timestamp <= baseline_cutoff]
    if not baseline_slices:
        baseline_slices = ordered[: max(1, len(ordered) // 3)]

    baseline_score, _ = compute_window_focus_score(
        baseline_slices, idle_threshold_sec=idle_threshold_sec
    )
    if baseline_score <= 0:
        return False, None

    recent_cutoff = ref_now - timedelta(minutes=15)
    recent_slices = [s for s in ordered if s.timestamp >= recent_cutoff]
    if not recent_slices:
        return False, None

    recent_mins = sum(max(0, s.duration_sec) for s in recent_slices) / 60.0
    if recent_mins <= 0.5:
        return False, None

    recent_score, _ = compute_window_focus_score(
        recent_slices, idle_threshold_sec=idle_threshold_sec
    )
    switches = sum(max(0, s.tab_switches) for s in recent_slices) + sum(
        1
        for i in range(1, len(recent_slices))
        if recent_slices[i].category != recent_slices[i - 1].category
    )
    switch_rate = switches / recent_mins
    drop_ratio = (baseline_score - recent_score) / baseline_score

    if drop_ratio > FATIGUE_DROP_RATIO and switch_rate > FATIGUE_SWITCH_RATE_PER_MIN:
        drop_pct = int(round(drop_ratio * 100))
        msg = (
            f"Fatigue alert: Focus dropped {drop_pct}% with {switch_rate:.1f} "
            "context switches/min. Cash in a 10-min Guilt-Free Break before doomscrolling starts."
        )
        return True, msg

    return False, None
