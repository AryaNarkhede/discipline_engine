import { describe, expect, it } from 'vitest';
import {
  buildFrictionGatePayload,
  computeEscalationLevel,
  isTimeboxActive,
  recordImpulse,
} from '../src/shared/friction.ts';

describe('dynamic friction escalation', () => {
  it('escalates from level 1 -> 2 -> 3 within 20 minute window', () => {
    const t0 = 1_700_000_000_000;
    let tracker = {};

    const first = computeEscalationLevel(tracker, 'reddit.com', t0, 20);
    expect(first.level).toBe(1);
    expect(first.countInWindow).toBe(1);

    tracker = recordImpulse(tracker, 'reddit.com', t0, 20);
    const second = computeEscalationLevel(tracker, 'reddit.com', t0 + 5 * 60_000, 20);
    expect(second.level).toBe(2);
    expect(second.countInWindow).toBe(2);

    tracker = recordImpulse(tracker, 'reddit.com', t0 + 5 * 60_000, 20);
    const third = computeEscalationLevel(tracker, 'reddit.com', t0 + 10 * 60_000, 20);
    expect(third.level).toBe(3);
    expect(third.countInWindow).toBe(3);
  });

  it('resets escalation after 20-minute window expires', () => {
    const t0 = 1_700_000_000_000;
    let tracker = recordImpulse({}, 'reddit.com', t0, 20);
    tracker = recordImpulse(tracker, 'reddit.com', t0 + 2 * 60_000, 20);

    const later = computeEscalationLevel(tracker, 'reddit.com', t0 + 25 * 60_000, 20);
    expect(later.level).toBe(1);
    expect(later.countInWindow).toBe(1);
  });

  it('builds deterministic challenges for levels 1, 2, and 3', () => {
    const rng = () => 0.25;
    const g1 = buildFrictionGatePayload(1, 15, rng);
    expect(g1.requireChallenge).toBe(false);
    expect(g1.countdownSec).toBe(10);

    const g2 = buildFrictionGatePayload(2, 35, rng);
    expect(g2.requireChallenge).toBe(true);
    expect(g2.challenge).not.toBeNull();
    expect(Number(g2.challenge!.answer)).toBeGreaterThan(0);

    const g3 = buildFrictionGatePayload(3, 65, rng);
    expect(g3.requirePhrase).toBe(true);
    expect(g3.multiStepPuzzle).toHaveLength(3);
  });

  it('detects active vs expired timeboxes', () => {
    const now = 1_700_000_000_000;
    expect(
      isTimeboxActive(
        {
          domain: 'reddit.com',
          intent: 'check thread',
          durationSec: 300,
          startedAt: now - 60_000,
          expiresAt: now + 240_000,
          level: 1,
        },
        now,
      ),
    ).toBe(true);

    expect(
      isTimeboxActive(
        {
          domain: 'reddit.com',
          intent: 'check thread',
          durationSec: 300,
          startedAt: now - 400_000,
          expiresAt: now - 100_000,
          level: 1,
        },
        now,
      ),
    ).toBe(false);
  });
});
