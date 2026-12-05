import {
  createDefaultSettings,
  createInitialStats,
  getTodayDateString,
} from './defaults.ts';
import type {
  ActiveTimebox,
  ExtensionSettings,
  ImpulseTracker,
  LocalStatsSnapshot,
  RawTelemetryEvent,
} from './types.ts';

export const STORAGE_KEYS = {
  SETTINGS: 'tracka_settings',
  STATS: 'tracka_stats',
  TIMEBOXES: 'tracka_timeboxes',
  IMPULSES: 'tracka_impulses',
  OUTBOX: 'tracka_telemetry_outbox',
  RECENT_EVENTS: 'tracka_recent_events',
} as const;

const MAX_OUTBOX_EVENTS = 1000;
const MAX_RECENT_EVENTS = 50;

export async function getSettings(): Promise<ExtensionSettings> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  const stored = result[STORAGE_KEYS.SETTINGS] as
    | Partial<ExtensionSettings>
    | undefined;
  const defaults = createDefaultSettings();
  if (!stored) return defaults;

  return {
    ...defaults,
    ...stored,
    youtubeFilter: {
      ...defaults.youtubeFilter,
      ...(stored.youtubeFilter ?? {}),
    },
    rules: {
      ...defaults.rules,
      ...(stored.rules ?? {}),
    },
  };
}

export async function saveSettings(
  settings: ExtensionSettings,
): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: settings });
}

export async function getStats(): Promise<LocalStatsSnapshot> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.STATS);
  const stored = result[STORAGE_KEYS.STATS] as LocalStatsSnapshot | undefined;
  const today = getTodayDateString();
  if (!stored) {
    return createInitialStats();
  }
  if (stored.todayDate !== today) {
    const fresh = createInitialStats();
    fresh.guiltFreeVaultMins = stored.guiltFreeVaultMins;
    fresh.localCoreConnected = stored.localCoreConnected;
    fresh.lastSyncAt = stored.lastSyncAt;
    await saveStats(fresh);
    return fresh;
  }
  return stored;
}

export async function saveStats(stats: LocalStatsSnapshot): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.STATS]: stats });
}

export async function getTimeboxes(): Promise<Record<string, ActiveTimebox>> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.TIMEBOXES);
  const stored =
    (result[STORAGE_KEYS.TIMEBOXES] as Record<string, ActiveTimebox>) ?? {};
  const now = Date.now();
  const active: Record<string, ActiveTimebox> = {};
  for (const [domain, box] of Object.entries(stored)) {
    if (box && box.expiresAt > now) {
      active[domain] = box;
    }
  }
  return active;
}

export async function saveTimeboxes(
  timeboxes: Record<string, ActiveTimebox>,
): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.TIMEBOXES]: timeboxes });
}

export async function getImpulseTracker(): Promise<ImpulseTracker> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.IMPULSES);
  return (result[STORAGE_KEYS.IMPULSES] as ImpulseTracker) ?? {};
}

export async function saveImpulseTracker(
  tracker: ImpulseTracker,
): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.IMPULSES]: tracker });
}

export async function getOutboxEvents(): Promise<RawTelemetryEvent[]> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.OUTBOX);
  return (result[STORAGE_KEYS.OUTBOX] as RawTelemetryEvent[]) ?? [];
}

export async function enqueueTelemetryEvent(
  event: RawTelemetryEvent,
): Promise<void> {
  const [outbox, recent] = await Promise.all([
    getOutboxEvents(),
    getRecentEvents(),
  ]);

  const nextOutbox = [...outbox, event].slice(-MAX_OUTBOX_EVENTS);
  const nextRecent = [event, ...recent].slice(0, MAX_RECENT_EVENTS);

  await chrome.storage.local.set({
    [STORAGE_KEYS.OUTBOX]: nextOutbox,
    [STORAGE_KEYS.RECENT_EVENTS]: nextRecent,
  });
}

export async function setOutboxEvents(
  events: RawTelemetryEvent[],
): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.OUTBOX]: events.slice(-MAX_OUTBOX_EVENTS),
  });
}

export async function getRecentEvents(): Promise<RawTelemetryEvent[]> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.RECENT_EVENTS);
  return (result[STORAGE_KEYS.RECENT_EVENTS] as RawTelemetryEvent[]) ?? [];
}
