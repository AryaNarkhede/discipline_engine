/* ─── Track C (Cloud API) & Track B (Local Core) Client ──────────
   Connects the React Dashboard (Track D) to:
   1. Track C FastAPI Gateway (/api/v1/* via Vite proxy or VITE_API_URL)
   2. Track B Local Core (http://127.0.0.1:47291) when running locally
   ────────────────────────────────────────────────────────────── */

const API_BASE = import.meta.env.VITE_API_URL || '';
const LOCAL_CORE_BASE = import.meta.env.VITE_LOCAL_CORE_URL || 'http://127.0.0.1:47291';
const TOKEN_KEY = 'discipline_engine_token';

export function getAuthToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

async function apiFetch(path, options = {}) {
  const token = getAuthToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 5000);

  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      signal: controller.signal,
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { detail: text };
    }
    if (!res.ok) {
      const err = new Error(data?.detail || `HTTP ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

export async function checkBackendHealth() {
  try {
    const data = await apiFetch('/health', { timeoutMs: 2000 });
    return data?.status === 'ok';
  } catch {
    return false;
  }
}

export async function registerUser({ username, email, password, role = 'Student', avatar = '🧑', dailyGoalMins = 180 }) {
  const data = await apiFetch('/api/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username,
      email,
      password,
      role,
      avatar,
      daily_goal_mins: dailyGoalMins,
    }),
  });
  if (data?.access_token) setAuthToken(data.access_token);
  return data;
}

export async function loginUser({ usernameOrEmail, password }) {
  const data = await apiFetch('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      username_or_email: usernameOrEmail,
      password,
    }),
  });
  if (data?.access_token) setAuthToken(data.access_token);
  return data;
}

export async function fetchMe() {
  return apiFetch('/api/v1/auth/me');
}

export async function fetchDashboardSummary() {
  return apiFetch('/api/v1/dashboard/summary');
}

export async function fetchLiveHud() {
  return apiFetch('/api/v1/telemetry/live');
}

export async function ingestTelemetryBatch(events, processImmediately = true) {
  return apiFetch('/api/v1/telemetry/ingest', {
    method: 'POST',
    body: JSON.stringify({
      events,
      process_immediately: processImmediately,
    }),
  });
}

export async function createBossFight({ title, targetMins = 120, deadline = null }) {
  return apiFetch('/api/v1/boss', {
    method: 'POST',
    body: JSON.stringify({
      title,
      target_mins: targetMins,
      deadline,
    }),
  });
}

export async function activateVaultBreak(minutes) {
  return apiFetch('/api/v1/vault/break', {
    method: 'POST',
    body: JSON.stringify({ minutes }),
  });
}

export async function fetchSquadLeaderboard() {
  return apiFetch('/api/v1/squad/leaderboard');
}

export async function fetchCoachInsights() {
  return apiFetch('/api/v1/insights/coach');
}

export async function runBackendWorker() {
  return apiFetch('/api/v1/worker/run', { method: 'POST' });
}

/* ── Track B Local Core Bridge (optional, fails gracefully if not running) ── */
export async function probeLocalCore() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 800);
  try {
    const res = await fetch(`${LOCAL_CORE_BASE}/stats/live?include_today=true`, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function notifyLocalCoreBreak(minutes, breakActiveUntil) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 800);
  try {
    await fetch(`${LOCAL_CORE_BASE}/break`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ minutes, break_active_until: breakActiveUntil }),
      signal: controller.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

export async function syncLocalCoreRules({ blocklist, paused }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 800);
  try {
    await fetch(`${LOCAL_CORE_BASE}/rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blocklist, paused }),
      signal: controller.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}
