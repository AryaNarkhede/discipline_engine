import { classifyDomain } from '../shared/classifier.ts';
import {
  computeFocusScore,
  computeInputCadenceScore,
  updateFlowIntegrity,
} from '../shared/engagement.ts';
import {
  computeEscalationLevel,
  isTimeboxActive,
  recordImpulse,
} from '../shared/friction.ts';
import {
  fetchLocalCoreRules,
  fetchLocalCoreStats,
  pushTelemetryBatch,
} from '../shared/localCoreClient.ts';
import { extractDomain, redactDomainForTelemetry } from '../shared/privacy.ts';
import {
  enqueueTelemetryEvent,
  getImpulseTracker,
  getOutboxEvents,
  getRecentEvents,
  getSettings,
  getStats,
  getTimeboxes,
  saveImpulseTracker,
  saveSettings,
  saveStats,
  saveTimeboxes,
  setOutboxEvents,
} from '../shared/storage.ts';
import type {
  ActiveTimebox,
  EngagementSnapshot,
  ExtensionMode,
  GateCheckResponse,
  RawTelemetryEvent,
  RuntimeMessage,
  TelemetryCategory,
  YouTubeEvaluation,
} from '../shared/types.ts';

const ALARM_TELEMETRY_FLUSH = 'tracka_telemetry_flush';
const ALARM_LOCAL_SYNC = 'tracka_local_core_sync';
const ALARM_BREAK_EXPIRE = 'tracka_break_expire';
const ALARM_TIMEBOX_PREFIX = 'tracka_timebox_';

interface ActiveSessionState {
  tabId: number | null;
  domain: string;
  incognito: boolean;
  category: TelemetryCategory;
  startedAt: number;
  lastTelemetryAt: number;
  tabSwitchesInWindow: number;
  recentSwitchTimestamps: number[];
  latestEngagement: EngagementSnapshot;
  latestYouTubeEval?: YouTubeEvaluation;
  deepWorkSecAccumulatorForVault: number;
  rollingWindow: {
    totalSec: number;
    idleSec: number;
    deepWorkSec: number;
    switches: number;
    windowStartedAt: number;
  };
}

function createEmptyEngagement(): EngagementSnapshot {
  return {
    scrollEvents: 0,
    scrollDistancePx: 0,
    keyEvents: 0,
    clickEvents: 0,
    mouseMoveEvents: 0,
    maxScrollDepthPct: 0,
    lastActiveAt: Date.now(),
  };
}

const sessionState: ActiveSessionState = {
  tabId: null,
  domain: '',
  incognito: false,
  category: 'uncategorized',
  startedAt: Date.now(),
  lastTelemetryAt: Date.now(),
  tabSwitchesInWindow: 0,
  recentSwitchTimestamps: [],
  latestEngagement: createEmptyEngagement(),
  deepWorkSecAccumulatorForVault: 0,
  rollingWindow: {
    totalSec: 0,
    idleSec: 0,
    deepWorkSec: 0,
    switches: 0,
    windowStartedAt: Date.now(),
  },
};

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `evt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function notifyAllTabsToRecheck(targetDomain?: string): Promise<void> {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.id || !tab.url) continue;
    if (targetDomain && extractDomain(tab.url) !== targetDomain) continue;
    chrome.tabs.sendMessage(tab.id, { type: 'RECHECK_PAGE' }).catch(() => {
      // Tab may not have content script injected (e.g. chrome://)
    });
  }
}

async function queryBrowserIdleSeconds(): Promise<number> {
  return new Promise((resolve) => {
    chrome.idle.queryState(60, (state) => {
      if (chrome.runtime.lastError) {
        resolve(0);
        return;
      }
      resolve(state === 'active' ? 0 : 60);
    });
  });
}

async function flushCurrentTelemetryWindow(switchedDomains = false): Promise<void> {
  const now = Date.now();
  const elapsedSec = Math.round((now - sessionState.lastTelemetryAt) / 1000);
  if (!sessionState.domain || elapsedSec < 2) {
    sessionState.lastTelemetryAt = now;
    return;
  }

  const settings = await getSettings();
  const stats = await getStats();

  const browserIdleSec = await queryBrowserIdleSeconds();
  const cadenceResult = computeInputCadenceScore(
    sessionState.latestEngagement,
    elapsedSec,
    now,
    settings.fakeWorkIdleThresholdSec,
  );

  const effectiveIdleSec = Math.min(
    elapsedSec,
    Math.max(cadenceResult.idleSec, browserIdleSec > 0 ? elapsedSec : 0),
  );
  const isFakeWork = cadenceResult.isFakeWork || browserIdleSec >= 60;
  const effectiveCadenceScore = isFakeWork ? 0 : cadenceResult.score;

  const redactedDomain = sessionState.incognito
    ? 'incognito.redacted'
    : redactDomainForTelemetry(sessionState.domain, {
        privacyStrictMode: settings.privacyStrictMode,
        customSensitiveDomains: settings.customSensitiveDomains,
      });

  const event: RawTelemetryEvent = {
    event_id: generateUuid(),
    timestamp: new Date(now).toISOString(),
    source: 'browser_ext',
    app_name: 'chrome.exe',
    domain: redactedDomain,
    category: sessionState.category,
    duration_sec: elapsedSec,
    idle_sec: effectiveIdleSec,
    input_cadence_score: effectiveCadenceScore,
    tab_switches: sessionState.tabSwitchesInWindow,
  };

  await enqueueTelemetryEvent(event);

  // Update rolling 5-minute Focus Score window
  if (now - sessionState.rollingWindow.windowStartedAt > 5 * 60_000) {
    sessionState.rollingWindow = {
      totalSec: 0,
      idleSec: 0,
      deepWorkSec: 0,
      switches: 0,
      windowStartedAt: now,
    };
  }

  const activeSec = Math.max(0, elapsedSec - effectiveIdleSec);
  sessionState.rollingWindow.totalSec += elapsedSec;
  sessionState.rollingWindow.idleSec += effectiveIdleSec;
  sessionState.rollingWindow.switches += sessionState.tabSwitchesInWindow;
  if (sessionState.category === 'deep_work' && !isFakeWork) {
    sessionState.rollingWindow.deepWorkSec += activeSec;
  }

  const focusScore = computeFocusScore({
    totalSec: sessionState.rollingWindow.totalSec,
    idleSec: sessionState.rollingWindow.idleSec,
    deepWorkSec: sessionState.rollingWindow.deepWorkSec,
    contextSwitches: sessionState.rollingWindow.switches,
  });

  const flowIntegrity = updateFlowIntegrity(stats.flowIntegrity, {
    previousCategory: stats.activeCategory || null,
    currentCategory: sessionState.category,
    switchedDomains,
    elapsedSec,
    isFakeWork,
  });

  // Tab switch velocity over last 60s
  sessionState.recentSwitchTimestamps =
    sessionState.recentSwitchTimestamps.filter((ts) => now - ts <= 60_000);

  const deltaMins = elapsedSec / 60;
  let deepWorkMinsToday = stats.deepWorkMinsToday;
  let shallowMinsToday = stats.shallowMinsToday;
  let distractedMinsToday = stats.distractedMinsToday;
  let idleMinsToday = stats.idleMinsToday;
  let xpEarnedToday = stats.xpEarnedToday;
  let guiltFreeVaultMins = stats.guiltFreeVaultMins;

  if (isFakeWork) {
    idleMinsToday = Number((idleMinsToday + deltaMins).toFixed(2));
  } else if (sessionState.category === 'deep_work') {
    deepWorkMinsToday = Number((deepWorkMinsToday + deltaMins).toFixed(2));
    // XP: ~10 XP/min scaled by Focus Score; paused on Fake Work!
    const earnedXp = (activeSec / 60) * 10 * (0.5 + focusScore / 200);
    xpEarnedToday = Math.round(xpEarnedToday + earnedXp);

    // Every 25 mins of verified deep work deposits +5 Guilt-Free Minutes
    sessionState.deepWorkSecAccumulatorForVault += activeSec;
    if (sessionState.deepWorkSecAccumulatorForVault >= 25 * 60) {
      const blocks = Math.floor(
        sessionState.deepWorkSecAccumulatorForVault / (25 * 60),
      );
      guiltFreeVaultMins += blocks * 5;
      sessionState.deepWorkSecAccumulatorForVault %= 25 * 60;
    }
  } else if (sessionState.category === 'distraction') {
    distractedMinsToday = Number((distractedMinsToday + deltaMins).toFixed(2));
  } else {
    shallowMinsToday = Number((shallowMinsToday + deltaMins).toFixed(2));
  }

  await saveStats({
    ...stats,
    focusScore,
    flowIntegrity,
    deepWorkMinsToday,
    shallowMinsToday,
    distractedMinsToday,
    idleMinsToday,
    xpEarnedToday,
    guiltFreeVaultMins,
    tabSwitchesPerMin: sessionState.recentSwitchTimestamps.length,
    isFakeWorkDetected: isFakeWork,
    activeDomain: redactedDomain,
    activeCategory: sessionState.category,
  });

  sessionState.lastTelemetryAt = now;
  sessionState.tabSwitchesInWindow = 0;
  sessionState.latestEngagement = {
    ...createEmptyEngagement(),
    lastActiveAt: sessionState.latestEngagement.lastActiveAt,
  };
}

async function handleActiveTabChanged(tab: chrome.tabs.Tab): Promise<void> {
  if (!tab.url) return;
  const nextDomain = extractDomain(tab.url);
  if (!nextDomain || nextDomain === 'browser.internal') return;

  const settings = await getSettings();
  const nextCategory = classifyDomain(
    nextDomain,
    settings.rules,
    nextDomain.includes('youtube.com') ? sessionState.latestYouTubeEval : undefined,
  );

  const switched = nextDomain !== sessionState.domain;
  if (switched) {
    await flushCurrentTelemetryWindow(true);
    const now = Date.now();
    sessionState.tabSwitchesInWindow += 1;
    sessionState.recentSwitchTimestamps.push(now);
  }

  sessionState.tabId = tab.id ?? null;
  sessionState.domain = nextDomain;
  sessionState.incognito = Boolean(tab.incognito);
  sessionState.category = nextCategory;
  sessionState.startedAt = Date.now();

  const stats = await getStats();
  await saveStats({
    ...stats,
    activeDomain: tab.incognito ? 'incognito.redacted' : nextDomain,
    activeCategory: nextCategory,
  });
}

async function syncWithLocalCore(): Promise<boolean> {
  const settings = await getSettings();
  const outbox = await getOutboxEvents();

  let connected = false;
  if (outbox.length > 0) {
    const pushResult = await pushTelemetryBatch(settings.localCoreUrl, outbox);
    if (pushResult.ok) {
      connected = true;
      await setOutboxEvents(outbox.slice(pushResult.sentCount));
    }
  }

  const [remoteStats, remoteRules] = await Promise.all([
    fetchLocalCoreStats(settings.localCoreUrl),
    fetchLocalCoreRules(settings.localCoreUrl),
  ]);

  if (remoteStats || remoteRules) {
    connected = true;
  }

  if (remoteRules) {
    const mergedRules = remoteRules.rules
      ? { ...settings.rules, ...remoteRules.rules }
      : settings.rules;
    const nextMode = remoteRules.mode ?? settings.mode;
    const nextBreakEndsAt =
      remoteRules.break_ends_at !== undefined
        ? remoteRules.break_ends_at
        : settings.breakEndsAt;
    await saveSettings({
      ...settings,
      rules: mergedRules,
      mode: nextMode,
      breakEndsAt: nextBreakEndsAt,
    });
  }

  const stats = await getStats();
  await saveStats({
    ...stats,
    localCoreConnected: connected,
    lastSyncAt: connected ? Date.now() : stats.lastSyncAt,
    guiltFreeVaultMins:
      remoteStats?.guilt_free_vault_mins ?? stats.guiltFreeVaultMins,
  });

  return connected;
}

async function checkGateForDomain(
  domain: string,
  youtubeEvaluation?: YouTubeEvaluation,
): Promise<GateCheckResponse> {
  const now = Date.now();
  let settings = await getSettings();

  // Expire Break Mode automatically if break timer elapsed
  if (
    settings.mode === 'break' &&
    settings.breakEndsAt !== null &&
    settings.breakEndsAt <= now
  ) {
    settings = { ...settings, mode: 'focus', breakEndsAt: null };
    await saveSettings(settings);
  }

  const stats = await getStats();

  if (settings.mode !== 'focus') {
    return {
      shouldIntercept: false,
      level: 1,
      impulseCountInWindow: 0,
      xpAtRisk: 0,
      flowIntegrity: stats.flowIntegrity,
      activeTimebox: null,
      mode: settings.mode,
      reason:
        settings.mode === 'break'
          ? 'Guilt-Free Break Mode active'
          : 'Focus protection paused',
    };
  }

  const category = classifyDomain(domain, settings.rules, youtubeEvaluation);
  const isDistraction =
    youtubeEvaluation?.action === 'intercept' || category === 'distraction';

  if (!isDistraction) {
    return {
      shouldIntercept: false,
      level: 1,
      impulseCountInWindow: 0,
      xpAtRisk: 0,
      flowIntegrity: stats.flowIntegrity,
      activeTimebox: null,
      mode: settings.mode,
      reason: youtubeEvaluation?.reason ?? `Classified as ${category}`,
    };
  }

  const timeboxes = await getTimeboxes();
  const activeBox = timeboxes[domain];
  if (isTimeboxActive(activeBox, now)) {
    return {
      shouldIntercept: false,
      level: activeBox.level,
      impulseCountInWindow: 0,
      xpAtRisk: 0,
      flowIntegrity: stats.flowIntegrity,
      activeTimebox: activeBox,
      mode: settings.mode,
      reason: 'Active intent timebox',
    };
  }

  // Record impulse for Dynamic Friction Escalation
  const tracker = await getImpulseTracker();
  const escalation = computeEscalationLevel(
    tracker,
    domain,
    now,
    settings.escalationWindowMin,
  );
  const updatedTracker = recordImpulse(
    tracker,
    domain,
    now,
    settings.escalationWindowMin,
  );
  await saveImpulseTracker(updatedTracker);

  await saveStats({
    ...stats,
    blockedAttemptsToday: stats.blockedAttemptsToday + 1,
  });

  const xpAtRisk = escalation.level === 1 ? 15 : escalation.level === 2 ? 35 : 65;

  return {
    shouldIntercept: true,
    level: escalation.level,
    impulseCountInWindow: escalation.countInWindow,
    xpAtRisk,
    flowIntegrity: stats.flowIntegrity,
    activeTimebox: null,
    mode: settings.mode,
    reason:
      youtubeEvaluation?.reason ??
      `${domain} is flagged as a distraction during Focus Mode.`,
  };
}

async function setExtensionMode(
  mode: ExtensionMode,
  breakDurationMin = 10,
): Promise<void> {
  const settings = await getSettings();
  const stats = await getStats();

  let breakEndsAt: number | null = null;
  let guiltFreeVaultMins = stats.guiltFreeVaultMins;

  if (mode === 'break') {
    const mins = Math.max(1, Math.min(breakDurationMin, Math.max(1, guiltFreeVaultMins || breakDurationMin)));
    breakEndsAt = Date.now() + mins * 60_000;
    if (guiltFreeVaultMins >= mins) {
      guiltFreeVaultMins -= mins;
    }
    await chrome.alarms.create(ALARM_BREAK_EXPIRE, { when: breakEndsAt });
  } else {
    await chrome.alarms.clear(ALARM_BREAK_EXPIRE);
  }

  await saveSettings({ ...settings, mode, breakEndsAt });
  await saveStats({ ...stats, guiltFreeVaultMins });
  await notifyAllTabsToRecheck();
}

function setupAlarms(): void {
  chrome.alarms.create(ALARM_TELEMETRY_FLUSH, { periodInMinutes: 0.5 });
  chrome.alarms.create(ALARM_LOCAL_SYNC, { periodInMinutes: 0.5 });
}

chrome.runtime.onInstalled.addListener(() => {
  setupAlarms();
  void syncWithLocalCore();
});

chrome.runtime.onStartup.addListener(() => {
  setupAlarms();
  void syncWithLocalCore();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_TELEMETRY_FLUSH) {
    void flushCurrentTelemetryWindow(false);
    return;
  }
  if (alarm.name === ALARM_LOCAL_SYNC) {
    void syncWithLocalCore();
    return;
  }
  if (alarm.name === ALARM_BREAK_EXPIRE) {
    void (async () => {
      const settings = await getSettings();
      if (settings.mode === 'break') {
        await saveSettings({ ...settings, mode: 'focus', breakEndsAt: null });
        await notifyAllTabsToRecheck();
      }
    })();
    return;
  }
  if (alarm.name.startsWith(ALARM_TIMEBOX_PREFIX)) {
    const domain = alarm.name.slice(ALARM_TIMEBOX_PREFIX.length);
    void notifyAllTabsToRecheck(domain);
  }
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  void chrome.tabs.get(tabId).then((tab) => handleActiveTabChanged(tab));
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (tab.active && (changeInfo.url || changeInfo.status === 'complete')) {
    void handleActiveTabChanged(tab);
  }
});

chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    void flushCurrentTelemetryWindow(false);
    return;
  }
  void chrome.tabs
    .query({ active: true, windowId })
    .then((tabs) => {
      if (tabs[0]) return handleActiveTabChanged(tabs[0]);
    });
});

chrome.runtime.onMessage.addListener(
  (message: RuntimeMessage, sender, sendResponse) => {
    void (async () => {
      switch (message.type) {
        case 'CHECK_GATE': {
          if (message.youtubeEvaluation && sender.tab?.active) {
            sessionState.latestYouTubeEval = message.youtubeEvaluation;
            sessionState.category = message.youtubeEvaluation.category;
          }
          const result = await checkGateForDomain(
            message.domain,
            message.youtubeEvaluation,
          );
          sendResponse(result);
          break;
        }

        case 'RECORD_ENGAGEMENT': {
          if (
            sender.tab?.active &&
            message.domain === sessionState.domain
          ) {
            sessionState.latestEngagement = message.snapshot;
            if (message.youtubeEvaluation) {
              sessionState.latestYouTubeEval = message.youtubeEvaluation;
              sessionState.category = message.youtubeEvaluation.category;
            }
          }
          sendResponse({ ok: true });
          break;
        }

        case 'GRANT_TIMEBOX': {
          const now = Date.now();
          const expiresAt = now + message.durationSec * 1000;
          const timeboxes = await getTimeboxes();
          const newBox: ActiveTimebox = {
            domain: message.domain,
            intent: message.intent,
            durationSec: message.durationSec,
            startedAt: now,
            expiresAt,
            level: message.level,
          };
          timeboxes[message.domain] = newBox;
          await saveTimeboxes(timeboxes);
          await chrome.alarms.create(
            `${ALARM_TIMEBOX_PREFIX}${message.domain}`,
            { when: expiresAt },
          );

          const stats = await getStats();
          await saveStats({
            ...stats,
            overridesToday: stats.overridesToday + 1,
          });
          sendResponse({ ok: true, timebox: newBox });
          break;
        }

        case 'END_TIMEBOX': {
          const timeboxes = await getTimeboxes();
          delete timeboxes[message.domain];
          await saveTimeboxes(timeboxes);
          await chrome.alarms.clear(`${ALARM_TIMEBOX_PREFIX}${message.domain}`);
          await notifyAllTabsToRecheck(message.domain);
          sendResponse({ ok: true });
          break;
        }

        case 'SET_MODE': {
          await setExtensionMode(message.mode, message.breakDurationMin);
          sendResponse({ ok: true });
          break;
        }

        case 'SET_DOMAIN_RULE': {
          const settings = await getSettings();
          settings.rules[message.domain] = message.category;
          await saveSettings(settings);
          if (message.domain === sessionState.domain) {
            sessionState.category = message.category;
          }
          await notifyAllTabsToRecheck(message.domain);
          sendResponse({ ok: true });
          break;
        }

        case 'GET_HUD_STATE': {
          const [settings, stats, timeboxes, outbox, recentEvents] =
            await Promise.all([
              getSettings(),
              getStats(),
              getTimeboxes(),
              getOutboxEvents(),
              getRecentEvents(),
            ]);
          sendResponse({
            settings,
            stats,
            timeboxes,
            outboxCount: outbox.length,
            recentEvents,
          });
          break;
        }

        case 'FORCE_SYNC': {
          await flushCurrentTelemetryWindow(false);
          const connected = await syncWithLocalCore();
          sendResponse({ ok: connected });
          break;
        }

        default:
          sendResponse({ ok: false });
      }
    })();

    return true;
  },
);
