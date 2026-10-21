/* ─── Discipline Engine Gamification Engine ─────────────────────────────
   Pure functions — no side-effects, easy to unit-test and tweak.
   ────────────────────────────────────────────────────────────── */

// ── Category weights ────────────────────────────────────────────
export const CATEGORY_WEIGHTS = {
  'Deep work': 1.0,
  Communication: 0.6,
  Learning: 0.8,
  Distraction: 0.0,
};

// ── Focus multiplier (0.5 – 2.0) ───────────────────────────────
// Based on session length in minutes and context switches per hour.
export function focusMultiplier(sessionMinutes, contextSwitchesPerHour) {
  const lengthBonus = Math.min(sessionMinutes / 45, 1); // peaks at 45 min
  const switchPenalty = Math.max(0, 1 - contextSwitchesPerHour * 0.1);
  return Math.max(0.5, Math.min(2.0, 0.5 + lengthBonus + switchPenalty * 0.5));
}

// ── Fatigue factor ──────────────────────────────────────────────
// Full XP up to 4 h, half XP up to 6 h, then zero.
export function fatigueFactor(activeHoursToday) {
  if (activeHoursToday <= 4) return 1.0;
  if (activeHoursToday <= 6) return 0.5;
  return 0.0;
}

// ── XP for an activity chunk ────────────────────────────────────
export function calcXP({
  activeMinutes,
  focusMult = 1.0,
  category = 'Deep work',
  intentional = false,
  activeHoursToday = 0,
}) {
  const catWeight = CATEGORY_WEIGHTS[category] ?? 0;
  const intentMult = intentional ? 1.25 : 1.0;
  const fatigue = fatigueFactor(activeHoursToday);
  return Math.round(activeMinutes * focusMult * catWeight * intentMult * fatigue);
}

// ── Level thresholds ────────────────────────────────────────────
export function xpToNext(level) {
  return Math.round(100 * Math.pow(level, 1.5));
}

export function levelFromTotalXP(totalXP) {
  let level = 1;
  let remaining = totalXP;
  while (remaining >= xpToNext(level)) {
    remaining -= xpToNext(level);
    level++;
  }
  return { level, xpInLevel: remaining, xpNeeded: xpToNext(level) };
}

// ── Streak logic ────────────────────────────────────────────────
export function shouldStreakCount(todayFocusMinutes, trailingMedian) {
  return todayFocusMinutes >= trailingMedian * 0.6;
}

export function computeMedian(arr) {
  if (!arr.length) return 60; // default
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

// ── Focus score (0-100) ─────────────────────────────────────────
// Higher is better: longer sessions + fewer switches = higher score.
export function focusScore(avgSessionMinutes, contextSwitches, totalMinutes) {
  if (totalMinutes === 0) return 0;
  const sessionScore = Math.min(avgSessionMinutes / 50, 1) * 50;
  const switchRate = contextSwitches / (totalMinutes / 60);
  const switchScore = Math.max(0, 50 - switchRate * 5);
  return Math.round(Math.min(100, sessionScore + switchScore));
}

// ── Boss fight ──────────────────────────────────────────────────
export const BOSS_MAX_HP = 120; // minutes of focus to defeat

export function bossHPRemaining(totalFocusMinutes) {
  return Math.max(0, BOSS_MAX_HP - totalFocusMinutes);
}
