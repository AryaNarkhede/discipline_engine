import { describe, expect, it } from 'vitest';
import {
  computeFocusScore,
  computeInputCadenceScore,
  updateFlowIntegrity,
} from '../src/shared/engagement.ts';

describe('engagement & focus scoring', () => {
  it('flags passive open tabs as fake work after idle threshold', () => {
    const now = 1_700_000_200_000;
    const res = computeInputCadenceScore(
      {
        scrollEvents: 0,
        scrollDistancePx: 0,
        keyEvents: 0,
        clickEvents: 0,
        mouseMoveEvents: 0,
        maxScrollDepthPct: 0,
        lastActiveAt: now - 150_000,
      },
      30,
      now,
      120,
    );

    expect(res.isFakeWork).toBe(true);
    expect(res.score).toBe(0);
  });

  it('computes high cadence score for active coding/reading', () => {
    const now = 1_700_000_200_000;
    const res = computeInputCadenceScore(
      {
        scrollEvents: 6,
        scrollDistancePx: 1200,
        keyEvents: 22,
        clickEvents: 4,
        mouseMoveEvents: 15,
        maxScrollDepthPct: 40,
        lastActiveAt: now - 2_000,
      },
      30,
      now,
      120,
    );

    expect(res.isFakeWork).toBe(false);
    expect(res.score).toBeGreaterThan(0.7);
  });

  it('computes Focus Score using the exact weighted formula', () => {
    // 100% active, 100% deep work, 0 switches => 100
    expect(
      computeFocusScore({
        totalSec: 300,
        idleSec: 0,
        deepWorkSec: 300,
        contextSwitches: 0,
      }),
    ).toBe(100);

    // 50% active, 0% deep work, 10 switches => 0.5*0.5*100 = 25
    expect(
      computeFocusScore({
        totalSec: 300,
        idleSec: 150,
        deepWorkSec: 0,
        contextSwitches: 10,
      }),
    ).toBe(25);
  });

  it('drains flow integrity on deep_work -> distraction context switches', () => {
    const drained = updateFlowIntegrity(90, {
      previousCategory: 'deep_work',
      currentCategory: 'distraction',
      switchedDomains: true,
      elapsedSec: 30,
      isFakeWork: false,
    });
    expect(drained).toBe(71);

    const recovered = updateFlowIntegrity(71, {
      previousCategory: 'deep_work',
      currentCategory: 'deep_work',
      switchedDomains: false,
      elapsedSec: 60,
      isFakeWork: false,
    });
    expect(recovered).toBe(77);
  });
});
