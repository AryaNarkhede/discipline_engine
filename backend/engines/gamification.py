"""Gamification rules (XP, levels, streaks, Guilt-Free Vault, Boss HP damage)."""

from dataclasses import dataclass


CATEGORY_WEIGHTS: dict[str, float] = {
    "Deep work": 1.0,
    "Communication": 0.6,
    "Learning": 0.8,
    "Distraction": 0.0,
    "Uncategorized": 0.0,
}

DEFAULT_BOSS_MAX_HP = 120


@dataclass(frozen=True)
class LevelProgress:
    level: int
    xp_in_level: int
    xp_needed: int


def fatigue_factor(active_hours_today: float) -> float:
    """Full XP <= 4h/day, half XP <= 6h/day, then zero to discourage unhealthy cramming."""
    if active_hours_today <= 4.0:
        return 1.0
    if active_hours_today <= 6.0:
        return 0.5
    return 0.0


def calc_xp(
    active_minutes: float,
    focus_mult: float = 1.0,
    category: str = "Deep work",
    intentional: bool = False,
    active_hours_today: float = 0.0,
    is_fake_work: bool = False,
) -> int:
    """
    Calculate XP earned for a verified activity block.
    Matches frontend src/lib/gamification.js and enforces anti-fake-work suppression.
    """
    if is_fake_work or active_minutes <= 0:
        return 0

    cat_weight = CATEGORY_WEIGHTS.get(category, 0.0)
    if cat_weight <= 0.0:
        return 0

    intent_mult = 1.25 if intentional else 1.0
    fatigue = fatigue_factor(active_hours_today)
    return int(round(active_minutes * focus_mult * cat_weight * intent_mult * fatigue))


def xp_to_next(level: int) -> int:
    """XP required to advance from `level` to `level + 1`: round(100 * level^1.5)."""
    return int(round(100 * (max(1, level) ** 1.5)))


def level_from_total_xp(total_xp: int) -> LevelProgress:
    """Derive current level, XP into current level, and XP needed for next level."""
    level = 1
    remaining = max(0, total_xp)
    while remaining >= xp_to_next(level):
        remaining -= xp_to_next(level)
        level += 1
    return LevelProgress(level=level, xp_in_level=remaining, xp_needed=xp_to_next(level))


def compute_median(values: list[float]) -> float:
    """Compute trailing median focus minutes, defaulting to 60.0 when history is empty."""
    if not values:
        return 60.0
    ordered = sorted(values)
    mid = len(ordered) // 2
    if len(ordered) % 2 != 0:
        return float(ordered[mid])
    return (ordered[mid - 1] + ordered[mid]) / 2.0


def should_streak_count(today_focus_minutes: float, trailing_median: float) -> bool:
    """Streak qualifies when today's focused minutes >= 60% of trailing median."""
    return today_focus_minutes >= trailing_median * 0.6


def calc_vault_minutes_earned(deep_work_mins: float, focus_score: int, is_fake_work: bool) -> int:
    """
    Bank Guilt-Free Time Vault minutes: 1 break minute earned per 5 minutes
    of verified deep work at Focus Score >= 60 (i.e., 5 break mins per 25-min sprint).
    """
    if is_fake_work or focus_score < 60 or deep_work_mins < 5.0:
        return 0
    return int(deep_work_mins // 5)


def calc_boss_hp_delta(deep_work_mins: float, focus_score: int, switch_count: int) -> int:
    """
    Compute net Boss HP change (negative = damage dealt, positive = boss regen).
    High-focus windows (>= 85) deal 1.25x critical-hit damage; heavy thrashing
    with minimal deep work lets the boss regenerate 2 HP.
    """
    if deep_work_mins >= 1.0 and focus_score >= 40:
        dmg = deep_work_mins * (1.25 if focus_score >= 85 else 1.0)
        return -max(1, int(round(dmg)))
    if switch_count >= 15 and deep_work_mins < 1.0:
        return 2
    return 0
