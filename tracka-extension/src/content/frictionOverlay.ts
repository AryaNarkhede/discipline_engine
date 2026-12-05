import {
  TIMEBOX_PRESETS_SEC,
  buildFrictionGatePayload,
  normalizePhrase,
} from '../shared/friction.ts';
import type {
  ActiveTimebox,
  FrictionEscalationLevel,
  GateCheckResponse,
} from '../shared/types.ts';

const OVERLAY_HOST_ID = 'tracka-friction-overlay-host';
const PILL_HOST_ID = 'tracka-timebox-pill-host';

export interface FrictionOverlayCallbacks {
  onGrantTimebox: (
    domain: string,
    intent: string,
    durationSec: number,
    level: FrictionEscalationLevel,
  ) => Promise<void>;
  onEndTimeboxEarly: (domain: string) => Promise<void>;
  onTimeboxExpired: () => void;
}

export class FrictionOverlayController {
  private countdownTimer: number | null = null;
  private pillTimer: number | null = null;
  private previousHtmlOverflow: string | null = null;
  private activeDomain = '';

  isOverlayOpen(): boolean {
    return Boolean(document.getElementById(OVERLAY_HOST_ID));
  }

  removeOverlay(): void {
    if (this.countdownTimer !== null) {
      window.clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    const host = document.getElementById(OVERLAY_HOST_ID);
    if (host) {
      host.remove();
    }
    if (this.previousHtmlOverflow !== null && document.documentElement) {
      document.documentElement.style.overflow = this.previousHtmlOverflow;
      this.previousHtmlOverflow = null;
    }
  }

  removeTimeboxPill(): void {
    if (this.pillTimer !== null) {
      window.clearInterval(this.pillTimer);
      this.pillTimer = null;
    }
    document.getElementById(PILL_HOST_ID)?.remove();
  }

  private pausePageMedia(): void {
    const mediaElements = document.querySelectorAll('video, audio');
    mediaElements.forEach((el) => {
      if (el instanceof HTMLMediaElement && !el.paused) {
        try {
          el.pause();
        } catch {
          // Ignore autoplay restriction errors
        }
      }
    });
  }

  showOverlay(
    domain: string,
    gate: GateCheckResponse,
    callbacks: FrictionOverlayCallbacks,
  ): void {
    this.removeTimeboxPill();

    if (this.isOverlayOpen() && this.activeDomain === domain) {
      return;
    }
    this.removeOverlay();
    this.activeDomain = domain;

    const payload = buildFrictionGatePayload(gate.level, gate.xpAtRisk);

    if (document.documentElement) {
      this.previousHtmlOverflow = document.documentElement.style.overflow;
      document.documentElement.style.overflow = 'hidden';
    }
    this.pausePageMedia();

    const host = document.createElement('div');
    host.id = OVERLAY_HOST_ID;
    host.style.cssText =
      'position:fixed;inset:0;z-index:2147483647;display:block;width:100vw;height:100vh;';

    const shadow = host.attachShadow({ mode: 'open' });

    const levelBadgeText =
      gate.level === 1
        ? 'LEVEL 1 • MINDFUL PAUSE'
        : gate.level === 2
          ? 'LEVEL 2 • COGNITIVE CHALLENGE'
          : 'LEVEL 3 • HIGH-FRICTION OVERRIDE';

    const levelAccent =
      gate.level === 1
        ? '#38bdf8'
        : gate.level === 2
          ? '#f59e0b'
          : '#fb7185';

    let selectedDurationSec = 300; // default 5 min
    let secondsLeft = payload.countdownSec;

    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial;
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      * { box-sizing: border-box; }
      .backdrop {
        position: fixed;
        inset: 0;
        background: radial-gradient(circle at top, rgba(30, 41, 59, 0.96), rgba(2, 6, 23, 0.985));
        backdrop-filter: blur(18px);
        color: #f8fafc;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        overflow-y: auto;
      }
      .card {
        width: 100%;
        max-width: 560px;
        background: rgba(15, 23, 42, 0.92);
        border: 1px solid rgba(148, 163, 184, 0.22);
        border-radius: 20px;
        padding: 28px;
        box-shadow: 0 25px 60px rgba(0, 0, 0, 0.65);
      }
      .top-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 16px;
        flex-wrap: wrap;
      }
      .badge {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 5px 12px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.06em;
        background: rgba(255, 255, 255, 0.06);
        border: 1px solid ${levelAccent};
        color: ${levelAccent};
      }
      .impulse-pill {
        font-size: 12px;
        color: #94a3b8;
        background: rgba(148, 163, 184, 0.1);
        padding: 4px 10px;
        border-radius: 999px;
      }
      h1 {
        margin: 0 0 6px;
        font-size: 22px;
        font-weight: 700;
        color: #f8fafc;
        line-height: 1.25;
      }
      .subtitle {
        margin: 0 0 18px;
        font-size: 13.5px;
        color: #94a3b8;
        line-height: 1.5;
      }
      .metrics-strip {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 10px;
        margin-bottom: 18px;
      }
      .metric-box {
        background: rgba(30, 41, 59, 0.7);
        border: 1px solid rgba(148, 163, 184, 0.14);
        border-radius: 12px;
        padding: 10px 12px;
      }
      .metric-label {
        font-size: 11px;
        color: #94a3b8;
        margin-bottom: 3px;
      }
      .metric-value {
        font-size: 16px;
        font-weight: 700;
        color: #f8fafc;
      }
      .countdown-box {
        background: rgba(15, 23, 42, 0.85);
        border: 1px solid rgba(56, 189, 248, 0.25);
        border-radius: 14px;
        padding: 14px 16px;
        margin-bottom: 18px;
      }
      .countdown-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 13px;
        font-weight: 600;
        margin-bottom: 8px;
        color: #cbd5e1;
      }
      .progress-track {
        width: 100%;
        height: 8px;
        background: rgba(148, 163, 184, 0.18);
        border-radius: 999px;
        overflow: hidden;
      }
      .progress-fill {
        height: 100%;
        width: 0%;
        background: linear-gradient(90deg, #38bdf8, #34d399);
        transition: width 0.3s ease;
      }
      .field-group {
        margin-bottom: 15px;
      }
      label {
        display: block;
        font-size: 12.5px;
        font-weight: 600;
        color: #e2e8f0;
        margin-bottom: 6px;
      }
      input[type="text"] {
        width: 100%;
        padding: 10px 12px;
        border-radius: 10px;
        border: 1px solid rgba(148, 163, 184, 0.28);
        background: rgba(2, 6, 23, 0.75);
        color: #f8fafc;
        font-size: 13.5px;
        outline: none;
      }
      input[type="text"]:focus {
        border-color: #38bdf8;
      }
      .challenge-box {
        background: rgba(30, 41, 59, 0.55);
        border: 1px solid rgba(245, 158, 11, 0.3);
        border-radius: 12px;
        padding: 14px;
        margin-bottom: 15px;
      }
      .challenge-prompt {
        font-size: 14px;
        font-weight: 600;
        color: #fde68a;
        margin-bottom: 8px;
      }
      .step-row {
        margin-bottom: 10px;
      }
      .step-row:last-child {
        margin-bottom: 0;
      }
      .phrase-target {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 12.5px;
        background: rgba(2, 6, 23, 0.7);
        padding: 8px 10px;
        border-radius: 8px;
        color: #fda4af;
        margin-bottom: 8px;
        user-select: none;
      }
      .timebox-row {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 8px;
      }
      .timebox-btn {
        padding: 9px 8px;
        border-radius: 10px;
        border: 1px solid rgba(148, 163, 184, 0.25);
        background: rgba(30, 41, 59, 0.7);
        color: #cbd5e1;
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
      }
      .timebox-btn.active {
        background: rgba(56, 189, 248, 0.2);
        border-color: #38bdf8;
        color: #f8fafc;
      }
      .error-msg {
        min-height: 18px;
        font-size: 12px;
        color: #fb7185;
        margin-bottom: 10px;
      }
      .actions {
        display: flex;
        gap: 10px;
        margin-top: 6px;
      }
      .btn-primary {
        flex: 1.2;
        padding: 12px 16px;
        border-radius: 12px;
        border: none;
        background: linear-gradient(135deg, #10b981, #059669);
        color: #ffffff;
        font-size: 13.5px;
        font-weight: 700;
        cursor: pointer;
      }
      .btn-secondary {
        flex: 1;
        padding: 12px 16px;
        border-radius: 12px;
        border: 1px solid rgba(148, 163, 184, 0.3);
        background: rgba(30, 41, 59, 0.8);
        color: #e2e8f0;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
      }
      .btn-secondary:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
    `;

    const backdrop = document.createElement('div');
    backdrop.className = 'backdrop';

    const card = document.createElement('div');
    card.className = 'card';

    const puzzleHtml = payload.multiStepPuzzle
      ? payload.multiStepPuzzle
          .map(
            (step, idx) => `
          <div class="step-row">
            <label>${step.prompt}</label>
            <input type="text" data-puzzle-step="${idx}" placeholder="Answer..." autocomplete="off" />
          </div>`,
          )
          .join('')
      : '';

    card.innerHTML = `
      <div class="top-row">
        <span class="badge">${levelBadgeText}</span>
        <span class="impulse-pill">Impulse #${gate.impulseCountInWindow} (20m window)</span>
      </div>
      <h1>Pause before entering <span data-domain></span></h1>
      <p class="subtitle" data-reason></p>

      <div class="metrics-strip">
        <div class="metric-box">
          <div class="metric-label">Flow Integrity</div>
          <div class="metric-value">${gate.flowIntegrity}%</div>
        </div>
        <div class="metric-box">
          <div class="metric-label">XP at Risk</div>
          <div class="metric-value">-${payload.xpAtRisk} XP</div>
        </div>
        <div class="metric-box">
          <div class="metric-label">Gate Mode</div>
          <div class="metric-value">Level ${gate.level}</div>
        </div>
      </div>

      <div class="countdown-box">
        <div class="countdown-header">
          <span data-breath-label>Take a slow breath...</span>
          <span data-countdown>${secondsLeft}s</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" data-progress></div>
        </div>
      </div>

      <div class="field-group">
        <label for="tracka-intent">Why are you opening this? (1 concise sentence)</label>
        <input id="tracka-intent" type="text" placeholder="e.g., Replying to lab partner on DM, then closing tab" autocomplete="off" />
      </div>

      ${
        payload.challenge
          ? `<div class="challenge-box">
              <div class="challenge-prompt">${payload.challenge.prompt}</div>
              <input id="tracka-challenge" type="text" placeholder="Enter exact numeric answer..." autocomplete="off" />
            </div>`
          : ''
      }

      ${
        payload.multiStepPuzzle
          ? `<div class="challenge-box">
              <div class="challenge-prompt">3-Step Cognitive Gate (Impulse Escalation Active)</div>
              ${puzzleHtml}
            </div>`
          : ''
      }

      ${
        payload.requirePhrase
          ? `<div class="field-group">
              <label>Type this conscious override phrase to confirm:</label>
              <div class="phrase-target">${payload.frictionPhrase}</div>
              <input id="tracka-phrase" type="text" placeholder="Type the phrase above..." autocomplete="off" />
            </div>`
          : ''
      }

      <div class="field-group">
        <label>Pick a strict Intent Timebox (gate re-engages automatically when time expires):</label>
        <div class="timebox-row">
          ${TIMEBOX_PRESETS_SEC.map(
            (p) =>
              `<button type="button" class="timebox-btn ${p.seconds === selectedDurationSec ? 'active' : ''}" data-duration="${p.seconds}">${p.label}</button>`,
          ).join('')}
        </div>
      </div>

      <div class="error-msg" data-error></div>

      <div class="actions">
        <button type="button" class="btn-primary" data-back>Return to Deep Work</button>
        <button type="button" class="btn-secondary" data-unlock disabled>Wait ${secondsLeft}s...</button>
      </div>
    `;

    card.querySelector('[data-domain]')!.textContent = domain;
    card.querySelector('[data-reason]')!.textContent =
      gate.reason || 'Distracting site intercepted during Focus Mode.';

    backdrop.appendChild(card);
    shadow.appendChild(style);
    shadow.appendChild(backdrop);
    (document.body || document.documentElement).appendChild(host);

    const countdownEl = shadow.querySelector('[data-countdown]') as HTMLElement;
    const breathLabelEl = shadow.querySelector('[data-breath-label]') as HTMLElement;
    const progressEl = shadow.querySelector('[data-progress]') as HTMLElement;
    const unlockBtn = shadow.querySelector('[data-unlock]') as HTMLButtonElement;
    const backBtn = shadow.querySelector('[data-back]') as HTMLButtonElement;
    const errorEl = shadow.querySelector('[data-error]') as HTMLElement;
    const intentInput = shadow.querySelector('#tracka-intent') as HTMLInputElement;

    const updateUnlockState = () => {
      if (secondsLeft > 0) {
        unlockBtn.disabled = true;
        unlockBtn.textContent = `Wait ${secondsLeft}s...`;
        return;
      }
      breathLabelEl.textContent = 'Breathing pause complete';
      unlockBtn.disabled = false;
      const mins = Math.round(selectedDurationSec / 60);
      unlockBtn.textContent = `Enter for ${mins}m Timebox`;
    };

    const totalSec = payload.countdownSec;
    this.countdownTimer = window.setInterval(() => {
      secondsLeft = Math.max(0, secondsLeft - 1);
      countdownEl.textContent = `${secondsLeft}s`;
      const pct = Math.round(((totalSec - secondsLeft) / totalSec) * 100);
      progressEl.style.width = `${pct}%`;
      updateUnlockState();
      if (secondsLeft === 0 && this.countdownTimer !== null) {
        window.clearInterval(this.countdownTimer);
        this.countdownTimer = null;
      }
    }, 1000);

    shadow.querySelectorAll('.timebox-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        shadow
          .querySelectorAll('.timebox-btn')
          .forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        selectedDurationSec = Number(
          (btn as HTMLElement).dataset.duration || '300',
        );
        updateUnlockState();
      });
    });

    backBtn.addEventListener('click', () => {
      if (window.history.length > 1) {
        window.history.back();
      } else {
        window.location.replace('about:blank');
      }
    });

    unlockBtn.addEventListener('click', async () => {
      errorEl.textContent = '';

      if (secondsLeft > 0) {
        errorEl.textContent = `Please wait ${secondsLeft}s before overriding.`;
        return;
      }

      const intent = intentInput.value.trim();
      if (intent.length < 6) {
        errorEl.textContent =
          'Enter a brief intent (at least 6 characters) before starting a timebox.';
        intentInput.focus();
        return;
      }

      if (payload.challenge) {
        const challengeInput = shadow.querySelector(
          '#tracka-challenge',
        ) as HTMLInputElement;
        if (challengeInput.value.trim() !== payload.challenge.answer) {
          errorEl.textContent = `Incorrect answer. Hint: ${payload.challenge.hint}`;
          challengeInput.focus();
          return;
        }
      }

      if (payload.multiStepPuzzle) {
        for (let i = 0; i < payload.multiStepPuzzle.length; i += 1) {
          const stepInput = shadow.querySelector(
            `[data-puzzle-step="${i}"]`,
          ) as HTMLInputElement;
          if (stepInput.value.trim() !== payload.multiStepPuzzle[i].answer) {
            errorEl.textContent = `Step ${i + 1} is incorrect. Double-check your math.`;
            stepInput.focus();
            return;
          }
        }
      }

      if (payload.requirePhrase) {
        const phraseInput = shadow.querySelector(
          '#tracka-phrase',
        ) as HTMLInputElement;
        if (
          normalizePhrase(phraseInput.value) !==
          normalizePhrase(payload.frictionPhrase)
        ) {
          errorEl.textContent =
            'Override phrase does not match. Type it carefully.';
          phraseInput.focus();
          return;
        }
      }

      unlockBtn.disabled = true;
      unlockBtn.textContent = 'Starting timebox...';
      await callbacks.onGrantTimebox(
        domain,
        intent,
        selectedDurationSec,
        gate.level,
      );
      this.removeOverlay();
    });
  }

  showTimeboxPill(
    timebox: ActiveTimebox,
    callbacks: FrictionOverlayCallbacks,
  ): void {
    this.removeTimeboxPill();

    const host = document.createElement('div');
    host.id = PILL_HOST_ID;
    host.style.cssText =
      'position:fixed;bottom:18px;right:18px;z-index:2147483640;display:block;';

    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial;
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      .pill {
        display: flex;
        align-items: center;
        gap: 10px;
        background: rgba(15, 23, 42, 0.92);
        border: 1px solid rgba(245, 158, 11, 0.45);
        color: #f8fafc;
        padding: 8px 12px;
        border-radius: 999px;
        font-size: 12px;
        box-shadow: 0 10px 26px rgba(0, 0, 0, 0.45);
        backdrop-filter: blur(10px);
      }
      .dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #f59e0b;
        flex-shrink: 0;
      }
      .timer {
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        color: #fde68a;
      }
      .intent {
        max-width: 180px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: #cbd5e1;
      }
      button {
        border: none;
        background: rgba(251, 113, 133, 0.2);
        color: #fda4af;
        border-radius: 999px;
        padding: 4px 8px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
      }
      button:hover {
        background: rgba(251, 113, 133, 0.35);
      }
    `;

    const pill = document.createElement('div');
    pill.className = 'pill';
    pill.innerHTML = `
      <span class="dot"></span>
      <span class="timer" data-timer>--:--</span>
      <span class="intent" data-intent></span>
      <button type="button" data-end>End Early</button>
    `;

    pill.querySelector('[data-intent]')!.textContent = timebox.intent;
    const timerEl = pill.querySelector('[data-timer]') as HTMLElement;
    const endBtn = pill.querySelector('[data-end]') as HTMLButtonElement;

    const renderRemaining = () => {
      const remainingSec = Math.max(
        0,
        Math.ceil((timebox.expiresAt - Date.now()) / 1000),
      );
      const mins = Math.floor(remainingSec / 60);
      const secs = remainingSec % 60;
      timerEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

      if (remainingSec <= 0) {
        this.removeTimeboxPill();
        callbacks.onTimeboxExpired();
      }
    };

    renderRemaining();
    this.pillTimer = window.setInterval(renderRemaining, 1000);

    endBtn.addEventListener('click', async () => {
      await callbacks.onEndTimeboxEarly(timebox.domain);
      this.removeTimeboxPill();
      callbacks.onTimeboxExpired();
    });

    shadow.appendChild(style);
    shadow.appendChild(pill);
    (document.body || document.documentElement).appendChild(host);
  }
}
