import type {
  ExtensionMode,
  RawTelemetryEvent,
  TelemetryCategory,
} from './types.ts';

export interface LocalCoreLiveStats {
  focus_score?: number;
  flow_integrity?: number;
  guilt_free_vault_mins?: number;
  mode?: ExtensionMode;
  xp_today?: number;
}

export interface LocalCoreRulesResponse {
  rules?: Record<string, TelemetryCategory>;
  mode?: ExtensionMode;
  break_ends_at?: number | null;
}

/**
 * Sends a batch of redacted telemetry events to Local Core (127.0.0.1:47291).
 * Supports both /events/batch and single-event /events fallback so Track B
 * can implement either endpoint shape seamlessly.
 */
export async function pushTelemetryBatch(
  baseUrl: string,
  events: RawTelemetryEvent[],
): Promise<{ ok: boolean; sentCount: number }> {
  if (events.length === 0) return { ok: true, sentCount: 0 };

  const cleanBase = baseUrl.replace(/\/+$/, '');

  try {
    const res = await fetch(`${cleanBase}/events/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ events }),
      signal: AbortSignal.timeout(3500),
    });

    if (res.ok) {
      return { ok: true, sentCount: events.length };
    }

    // Fallback: if Local Core only exposes single POST /events
    if (res.status === 404 || res.status === 405) {
      let sent = 0;
      for (const evt of events) {
        const singleRes = await fetch(`${cleanBase}/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(evt),
          signal: AbortSignal.timeout(2500),
        });
        if (!singleRes.ok) {
          return { ok: false, sentCount: sent };
        }
        sent += 1;
      }
      return { ok: true, sentCount: sent };
    }

    return { ok: false, sentCount: 0 };
  } catch {
    return { ok: false, sentCount: 0 };
  }
}

export async function fetchLocalCoreStats(
  baseUrl: string,
): Promise<LocalCoreLiveStats | null> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  try {
    const res = await fetch(`${cleanBase}/stats/live`, {
      method: 'GET',
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;
    return (await res.json()) as LocalCoreLiveStats;
  } catch {
    return null;
  }
}

export async function fetchLocalCoreRules(
  baseUrl: string,
): Promise<LocalCoreRulesResponse | null> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  try {
    const res = await fetch(`${cleanBase}/rules`, {
      method: 'GET',
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;
    return (await res.json()) as LocalCoreRulesResponse;
  } catch {
    return null;
  }
}
