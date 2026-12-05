import type { EngagementSnapshot, TelemetryCategory } from './types.ts';

/**
 * Computes a 0.0 - 1.0 input cadence score from browser interaction counters
 * over a telemetry window (default 30s). Zero interactions -> 0.0.
 */
export function computeInputCadenceScore(
  snapshot: EngagementSnapshot,
  windowSec = 30,
  now = Date.now(),
  fakeWorkIdleThresholdSec = 120,
): { score: number; idleSec: number; isFakeWork: boolean } {
  const idleSec = Math.max(
    0,
    Math.round((now - snapshot.lastActiveAt) / 1000),
  );

  if (idleSec >= fakeWorkIdleThresholdSec) {
    return {
      score: 0,
      idleSec: Math.min(windowSec, idleSec),
      isFakeWork: true,
    };
  }

  // Weighted active signals per window
  const keyWeight = Math.min(1, snapshot.keyEvents / 25) * 0.45;
  const scrollWeight =
    Math.min(1, snapshot.scrollEvents / 8 + snapshot.scrollDistancePx / 1800) *
    0.3;
  const clickWeight = Math.min(1, snapshot.clickEvents / 6) * 0.15;
  const moveWeight = Math.min(1, snapshot.mouseMoveEvents / 20) * 0.1;

  const rawScore = keyWeight + scrollWeight + clickWeight + moveWeight;
  const capped = Math.max(0, Math.min(1, Number(rawScore.toFixed(2))));

  const effectiveIdleSec = Math.min(
    windowSec,
    idleSec >= windowSec ? windowSec : Math.round(idleSec * 0.5),
  );

  return {
    score: capped,
    idleSec: effectiveIdleSec,
    isFakeWork: false,
  };
}

export interface FocusWindowInput {
  totalSec: number;
  idleSec: number;
  deepWorkSec: number;
  contextSwitches: number;
}

/**
 * Exact Focus Score formula from architecture spec:
 * Focus Score = 100 * (0.5 * E_active + 0.3 * R_work + 0.2 * (1 - P_switch))
 */
export function computeFocusScore(input: FocusWindowInput): number {
  const total = Math.max(1, input.totalSec);
  const eActive = Math.max(0, Math.min(1, 1 - input.idleSec / total));
  const rWork = Math.max(0, Math.min(1, input.deepWorkSec / total));
  const pSwitch = Math.max(0, Math.min(1, input.contextSwitches / 10));

  const score = 100 * (0.5 * eActive + 0.3 * rWork + 0.2 * (1 - pSwitch));
  return Math.round(Math.max(0, Math.min(100, score)));
}

/**
 * Updates the live Attention Residue / Flow Integrity bar (0..100).
 * Rapid context switches between unrelated apps/categories drain Flow Integrity;
 * sustained deep work steadily restores it.
 */
export function updateFlowIntegrity(
  currentFlow: number,
  params: {
    previousCategory: TelemetryCategory | null;
    currentCategory: TelemetryCategory;
    switchedDomains: boolean;
    elapsedSec: number;
    isFakeWork: boolean;
  },
): number {
  let next = currentFlow;

  if (params.switchedDomains) {
    if (
      params.previousCategory === 'deep_work' &&
      params.currentCategory === 'distraction'
    ) {
      next -= 14;
    } else if (
      params.previousCategory !== null &&
      params.previousCategory !== params.currentCategory
    ) {
      next -= 7;
    } else {
      next -= 2;
    }
  }

  if (params.isFakeWork) {
    next -= 4;
  } else if (params.currentCategory === 'deep_work' && !params.switchedDomains) {
    next += (params.elapsedSec / 60) * 6;
  } else if (params.currentCategory === 'distraction') {
    next -= (params.elapsedSec / 60) * 10;
  }

  return Math.round(Math.max(0, Math.min(100, next)));
}
