import type {
  ActiveTimebox,
  FrictionEscalationLevel,
  ImpulseTracker,
} from './types.ts';

export interface MathChallenge {
  kind: 'arithmetic';
  prompt: string;
  answer: string;
  hint: string;
}

export interface SequenceChallenge {
  kind: 'sequence';
  prompt: string;
  answer: string;
  hint: string;
}

export interface LogicStep {
  prompt: string;
  answer: string;
}

export interface FrictionGatePayload {
  level: FrictionEscalationLevel;
  countdownSec: number;
  requireIntent: boolean;
  requireChallenge: boolean;
  requirePhrase: boolean;
  challenge: MathChallenge | SequenceChallenge | null;
  multiStepPuzzle: LogicStep[] | null;
  frictionPhrase: string;
  xpAtRisk: number;
}

export const FRICTION_PHRASES: string[] = [
  'I am trading deep focus for a timed break',
  'I choose a bounded pause over endless scrolling',
  'This is a conscious detour with a hard stop',
];

export const TIMEBOX_PRESETS_SEC = [
  { label: '2 min', seconds: 120 },
  { label: '5 min', seconds: 300 },
  { label: '10 min', seconds: 600 },
  { label: '15 min', seconds: 900 },
] as const;

export function pruneImpulses(
  timestamps: number[],
  now: number,
  windowMin = 20,
): number[] {
  const cutoff = now - windowMin * 60_000;
  return timestamps.filter((ts) => ts >= cutoff && ts <= now);
}

/**
 * Computes the current escalation level (1, 2, or 3) based on how many times
 * the user attempted to open a distraction within the sliding window (default 20 min).
 */
export function computeEscalationLevel(
  tracker: ImpulseTracker,
  domain: string,
  now = Date.now(),
  windowMin = 20,
): { level: FrictionEscalationLevel; countInWindow: number } {
  const recent = pruneImpulses(tracker[domain] ?? [], now, windowMin);
  // Including the current attempt:
  const attemptNumber = recent.length + 1;
  if (attemptNumber <= 1) {
    return { level: 1, countInWindow: attemptNumber };
  }
  if (attemptNumber === 2) {
    return { level: 2, countInWindow: attemptNumber };
  }
  return { level: 3, countInWindow: attemptNumber };
}

export function recordImpulse(
  tracker: ImpulseTracker,
  domain: string,
  now = Date.now(),
  windowMin = 20,
): ImpulseTracker {
  const pruned = pruneImpulses(tracker[domain] ?? [], now, windowMin);
  return {
    ...tracker,
    [domain]: [...pruned, now],
  };
}

export function isTimeboxActive(
  timebox: ActiveTimebox | undefined | null,
  now = Date.now(),
): timebox is ActiveTimebox {
  return Boolean(timebox && timebox.expiresAt > now);
}

export function generateArithmeticChallenge(
  rng: () => number = Math.random,
): MathChallenge {
  const a = 12 + Math.floor(rng() * 17); // 12..28
  const b = 4 + Math.floor(rng() * 11); // 4..14
  const c = 3 + Math.floor(rng() * 19); // 3..21
  return {
    kind: 'arithmetic',
    prompt: `(${a} × ${b}) + ${c} = ?`,
    answer: String(a * b + c),
    hint: `Multiply ${a} by ${b}, then add ${c}.`,
  };
}

export function generateSequenceChallenge(
  rng: () => number = Math.random,
): SequenceChallenge {
  const start = 2 + Math.floor(rng() * 7);
  const step = 3 + Math.floor(rng() * 6);
  const seq = [
    start,
    start + step,
    start + step * 2,
    start + step * 3,
  ];
  const next = start + step * 4;
  return {
    kind: 'sequence',
    prompt: `Next number in sequence: ${seq.join(', ')}, ?`,
    answer: String(next),
    hint: `Constant difference of +${step}.`,
  };
}

export function generateThreeStepLogicPuzzle(
  rng: () => number = Math.random,
): LogicStep[] {
  const x = 11 + Math.floor(rng() * 14);
  const y = 3 + Math.floor(rng() * 8);
  const step1 = x * y;

  const base = 4 + Math.floor(rng() * 5);
  const diff = 5 + Math.floor(rng() * 6);
  const seq = [base, base + diff, base + diff * 2, base + diff * 3];
  const step2 = base + diff * 4;

  const remainderTarget = 20 + Math.floor(rng() * 15);
  const subtract = 7 + Math.floor(rng() * 9);
  const step3 = remainderTarget - subtract;

  return [
    {
      prompt: `Step 1/3 — Arithmetic: ${x} × ${y} = ?`,
      answer: String(step1),
    },
    {
      prompt: `Step 2/3 — Pattern: ${seq.join(', ')}, ?`,
      answer: String(step2),
    },
    {
      prompt: `Step 3/3 — Mental check: ${remainderTarget} − ${subtract} = ?`,
      answer: String(step3),
    },
  ];
}

export function buildFrictionGatePayload(
  level: FrictionEscalationLevel,
  xpAtRisk: number,
  rng: () => number = Math.random,
): FrictionGatePayload {
  const phraseIdx = Math.floor(rng() * FRICTION_PHRASES.length);
  const frictionPhrase = FRICTION_PHRASES[phraseIdx] ?? FRICTION_PHRASES[0];

  if (level === 1) {
    return {
      level,
      countdownSec: 10,
      requireIntent: true,
      requireChallenge: false,
      requirePhrase: false,
      challenge: null,
      multiStepPuzzle: null,
      frictionPhrase,
      xpAtRisk,
    };
  }

  if (level === 2) {
    const useSequence = rng() >= 0.5;
    return {
      level,
      countdownSec: 15,
      requireIntent: true,
      requireChallenge: true,
      requirePhrase: false,
      challenge: useSequence
        ? generateSequenceChallenge(rng)
        : generateArithmeticChallenge(rng),
      multiStepPuzzle: null,
      frictionPhrase,
      xpAtRisk,
    };
  }

  return {
    level,
    countdownSec: 15,
    requireIntent: true,
    requireChallenge: true,
    requirePhrase: true,
    challenge: null,
    multiStepPuzzle: generateThreeStepLogicPuzzle(rng),
    frictionPhrase,
    xpAtRisk,
  };
}

export function normalizePhrase(input: string): string {
  return input.trim().replace(/\s+/g, ' ').toLowerCase();
}
