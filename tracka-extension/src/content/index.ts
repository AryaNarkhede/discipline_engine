import { extractDomain } from '../shared/privacy.ts';
import { getSettings } from '../shared/storage.ts';
import type {
  FrictionEscalationLevel,
  GateCheckResponse,
  RuntimeMessage,
  YouTubeEvaluation,
} from '../shared/types.ts';
import { evaluateYouTubeContext } from '../shared/youtube.ts';
import { EngagementTracker } from './engagementTracker.ts';
import {
  FrictionOverlayController,
  type FrictionOverlayCallbacks,
} from './frictionOverlay.ts';
import {
  applyYouTubeFocusHygiene,
  extractYouTubeContext,
  isYouTubeHost,
  showYouTubeAllowBadge,
} from './youtubeDom.ts';

const engagementTracker = new EngagementTracker();
const overlay = new FrictionOverlayController();

let lastEvaluatedUrl = '';
let lastYouTubeEvaluation: YouTubeEvaluation | undefined;
let evaluationTimeout: number | null = null;

function sendRuntimeMessage<T>(message: RuntimeMessage): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (response: T) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response ?? null);
      });
    } catch {
      resolve(null);
    }
  });
}

const overlayCallbacks: FrictionOverlayCallbacks = {
  onGrantTimebox: async (
    domain: string,
    intent: string,
    durationSec: number,
    level: FrictionEscalationLevel,
  ) => {
    await sendRuntimeMessage({
      type: 'GRANT_TIMEBOX',
      domain,
      intent,
      durationSec,
      level,
    });
    await evaluateCurrentPage(true);
  },
  onEndTimeboxEarly: async (domain: string) => {
    await sendRuntimeMessage({
      type: 'END_TIMEBOX',
      domain,
    });
  },
  onTimeboxExpired: () => {
    void evaluateCurrentPage(true);
  },
};

async function evaluateCurrentPage(force = false): Promise<void> {
  const currentUrl = window.location.href;
  const domain = extractDomain(currentUrl);
  if (!domain || domain === 'browser.internal') return;

  if (!force && currentUrl === lastEvaluatedUrl && overlay.isOverlayOpen()) {
    return;
  }
  lastEvaluatedUrl = currentUrl;

  const settings = await getSettings();
  let ytEval: YouTubeEvaluation | undefined;

  if (isYouTubeHost(window.location.hostname)) {
    const ytContext = extractYouTubeContext();
    ytEval = evaluateYouTubeContext(ytContext, settings.youtubeFilter);
    lastYouTubeEvaluation = ytEval;

    const hygieneEnabled =
      settings.mode === 'focus' &&
      settings.youtubeFilter.hideSidebarRecommendations;
    applyYouTubeFocusHygiene(hygieneEnabled);
    showYouTubeAllowBadge(settings.mode === 'focus' ? ytEval : null);
  } else {
    lastYouTubeEvaluation = undefined;
    showYouTubeAllowBadge(null);
  }

  const gate = await sendRuntimeMessage<GateCheckResponse>({
    type: 'CHECK_GATE',
    domain,
    url: currentUrl,
    youtubeEvaluation: ytEval,
  });

  if (!gate) return;

  if (gate.shouldIntercept) {
    overlay.showOverlay(domain, gate, overlayCallbacks);
  } else {
    overlay.removeOverlay();
    if (gate.activeTimebox) {
      overlay.showTimeboxPill(gate.activeTimebox, overlayCallbacks);
    } else {
      overlay.removeTimeboxPill();
    }
  }
}

function scheduleEvaluation(delayMs = 250, force = false): void {
  if (evaluationTimeout !== null) {
    window.clearTimeout(evaluationTimeout);
  }
  evaluationTimeout = window.setTimeout(() => {
    evaluationTimeout = null;
    void evaluateCurrentPage(force);
  }, delayMs);
}

function startContentScript(): void {
  engagementTracker.start();

  // Immediate check for non-YouTube distracting domains (e.g. reddit, instagram)
  if (!isYouTubeHost(window.location.hostname)) {
    void evaluateCurrentPage(true);
  } else {
    // YouTube Shorts & Home can be intercepted immediately; /watch waits briefly for title/channel DOM
    if (
      window.location.pathname.startsWith('/shorts') ||
      window.location.pathname === '/'
    ) {
      void evaluateCurrentPage(true);
    } else {
      scheduleEvaluation(600, true);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      scheduleEvaluation(300, true);
    });
  }

  // YouTube SPA navigation & general history navigation hooks
  window.addEventListener('yt-navigate-finish', () => {
    scheduleEvaluation(650, true);
  });
  window.addEventListener('popstate', () => {
    scheduleEvaluation(400, true);
  });

  // Fallback SPA URL change watcher
  let watchedHref = window.location.href;
  window.setInterval(() => {
    if (window.location.href !== watchedHref) {
      watchedHref = window.location.href;
      scheduleEvaluation(550, true);
    }
  }, 800);

  // Report engagement metrics every 15s while tab is visible
  window.setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    const domain = extractDomain(window.location.href);
    if (!domain || domain === 'browser.internal') return;

    if (isYouTubeHost(window.location.hostname)) {
      void evaluateCurrentPage(false);
    }

    const snapshot = engagementTracker.flushSnapshot();
    void sendRuntimeMessage({
      type: 'RECORD_ENGAGEMENT',
      domain,
      snapshot,
      youtubeEvaluation: lastYouTubeEvaluation,
    });
  }, 15_000);

  chrome.runtime.onMessage.addListener((message: RuntimeMessage) => {
    if (message.type === 'RECHECK_PAGE') {
      void evaluateCurrentPage(true);
    }
  });
}

startContentScript();
