"""Sessionizer that groups raw telemetry events into coherent focus windows."""

from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Sequence

from backend.engines.focus_engine import (
    TelemetryPoint,
    compute_window_focus_score,
    detect_fatigue_burnout,
)


SESSION_WINDOW_MINUTES = 5
MAX_EVENT_GAP_SEC = 600  # 10 min gap starts a fresh session bucket


@dataclass(frozen=True)
class SessionizedBlock:
    """Computed session window ready for database persistence and gamification."""

    start_time: datetime
    end_time: datetime
    primary_category: str
    focus_score: int
    deep_work_mins: float
    active_mins: float
    total_mins: float
    switch_count: int
    avg_cadence: float
    flow_integrity: int
    is_fake_work: bool
    fatigue_flagged: bool
    fatigue_message: str | None
    intentional: bool


def _ensure_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def sessionize_telemetry(
    points: Sequence[TelemetryPoint],
    baseline_focus_score: float | None = None,
) -> list[SessionizedBlock]:
    """
    Bucket chronological telemetry events into 5-minute focus windows and evaluate
    Focus Score, fake-work detection, and rolling 15-min fatigue alerts.
    """
    if not points:
        return []

    ordered = sorted(points, key=lambda p: _ensure_utc(p.timestamp))
    buckets: list[list[TelemetryPoint]] = []

    current_bucket: list[TelemetryPoint] = [ordered[0]]
    bucket_start = _ensure_utc(ordered[0].timestamp)
    prev_end = bucket_start + timedelta(seconds=ordered[0].duration_sec)

    for pt in ordered[1:]:
        pt_ts = _ensure_utc(pt.timestamp)
        gap_sec = (pt_ts - prev_end).total_seconds()
        window_span_sec = (pt_ts - bucket_start).total_seconds()

        if gap_sec > MAX_EVENT_GAP_SEC or window_span_sec >= SESSION_WINDOW_MINUTES * 60:
            buckets.append(current_bucket)
            current_bucket = [pt]
            bucket_start = pt_ts
        else:
            current_bucket.append(pt)

        prev_end = max(prev_end, pt_ts + timedelta(seconds=pt.duration_sec))

    if current_bucket:
        buckets.append(current_bucket)

    results: list[SessionizedBlock] = []
    rolling_scores: list[tuple[int, int, float]] = []  # (score, switches, mins)

    for bucket in buckets:
        metrics = compute_window_focus_score(bucket)
        start_time = _ensure_utc(bucket[0].timestamp)
        last_pt = bucket[-1]
        end_time = max(
            start_time + timedelta(seconds=metrics.total_sec),
            _ensure_utc(last_pt.timestamp) + timedelta(seconds=last_pt.duration_sec),
        )

        cat_weights: Counter[str] = Counter()
        for pt in bucket:
            cat_weights[pt.category] += pt.duration_sec
        primary_category = cat_weights.most_common(1)[0][0]
        if metrics.is_fake_work:
            primary_category = "Uncategorized"

        intentional = any(pt.intentional for pt in bucket)
        window_mins = metrics.total_sec / 60.0
        rolling_scores.append((metrics.focus_score, metrics.context_switches, window_mins))

        # Baseline is either caller-supplied (first 20m of day/session) or earliest windows here.
        if baseline_focus_score is not None:
            effective_baseline = baseline_focus_score
        else:
            early = rolling_scores[:4]
            effective_baseline = sum(s for s, _, _ in early) / len(early)

        # Rolling 15-minute slice = last 3 five-minute windows
        recent_slice = rolling_scores[-3:]
        recent_mins = sum(m for _, _, m in recent_slice)
        recent_switches = sum(sw for _, sw, _ in recent_slice)
        recent_avg_score = sum(s for s, _, _ in recent_slice) / len(recent_slice)

        fatigue_flagged, fatigue_msg = detect_fatigue_burnout(
            baseline_focus_score=effective_baseline,
            rolling_15m_focus_score=recent_avg_score,
            rolling_15m_switches=recent_switches,
            rolling_15m_minutes=recent_mins,
        )

        results.append(
            SessionizedBlock(
                start_time=start_time,
                end_time=end_time,
                primary_category=primary_category,
                focus_score=metrics.focus_score,
                deep_work_mins=round(metrics.deep_work_sec / 60.0, 2),
                active_mins=round(metrics.active_sec / 60.0, 2),
                total_mins=round(window_mins, 2),
                switch_count=metrics.context_switches,
                avg_cadence=metrics.avg_cadence,
                flow_integrity=metrics.flow_integrity,
                is_fake_work=metrics.is_fake_work,
                fatigue_flagged=fatigue_flagged,
                fatigue_message=fatigue_msg,
                intentional=intentional,
            )
        )

    return results
