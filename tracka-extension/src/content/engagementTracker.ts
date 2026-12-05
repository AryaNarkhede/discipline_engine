import type { EngagementSnapshot } from '../shared/types.ts';

export class EngagementTracker {
  private scrollEvents = 0;
  private scrollDistancePx = 0;
  private keyEvents = 0;
  private clickEvents = 0;
  private mouseMoveEvents = 0;
  private maxScrollDepthPct = 0;
  private lastActiveAt = Date.now();
  private lastScrollY = 0;
  private lastMouseMoveSample = 0;
  private attached = false;

  private onScroll = (): void => {
    const currentY = window.scrollY || 0;
    const delta = Math.abs(currentY - this.lastScrollY);
    this.lastScrollY = currentY;
    this.scrollEvents += 1;
    this.scrollDistancePx += delta;
    this.lastActiveAt = Date.now();

    const docHeight = Math.max(
      1,
      document.documentElement.scrollHeight - window.innerHeight,
    );
    const pct = Math.min(100, Math.round((currentY / docHeight) * 100));
    if (pct > this.maxScrollDepthPct) {
      this.maxScrollDepthPct = pct;
    }
  };

  private onKeyDown = (): void => {
    this.keyEvents += 1;
    this.lastActiveAt = Date.now();
  };

  private onPointerDown = (): void => {
    this.clickEvents += 1;
    this.lastActiveAt = Date.now();
  };

  private onMouseMove = (): void => {
    const now = Date.now();
    if (now - this.lastMouseMoveSample < 900) return;
    this.lastMouseMoveSample = now;
    this.mouseMoveEvents += 1;
    this.lastActiveAt = now;
  };

  start(): void {
    if (this.attached) return;
    this.attached = true;
    this.lastScrollY = window.scrollY || 0;
    this.lastActiveAt = Date.now();

    window.addEventListener('scroll', this.onScroll, { passive: true });
    window.addEventListener('keydown', this.onKeyDown, { passive: true });
    window.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    window.addEventListener('mousemove', this.onMouseMove, { passive: true });
  }

  stop(): void {
    if (!this.attached) return;
    this.attached = false;
    window.removeEventListener('scroll', this.onScroll);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('mousemove', this.onMouseMove);
  }

  flushSnapshot(): EngagementSnapshot {
    const snapshot: EngagementSnapshot = {
      scrollEvents: this.scrollEvents,
      scrollDistancePx: Math.round(this.scrollDistancePx),
      keyEvents: this.keyEvents,
      clickEvents: this.clickEvents,
      mouseMoveEvents: this.mouseMoveEvents,
      maxScrollDepthPct: this.maxScrollDepthPct,
      lastActiveAt: this.lastActiveAt,
    };

    this.scrollEvents = 0;
    this.scrollDistancePx = 0;
    this.keyEvents = 0;
    this.clickEvents = 0;
    this.mouseMoveEvents = 0;

    return snapshot;
  }
}
