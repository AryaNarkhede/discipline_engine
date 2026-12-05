import { useCallback, useEffect, useState } from 'react';
import { createDefaultSettings } from '../shared/defaults.ts';
import { normalizeDomain } from '../shared/privacy.ts';
import { saveSettings } from '../shared/storage.ts';
import type {
  ExtensionSettings,
  RawTelemetryEvent,
  RuntimeMessage,
  TelemetryCategory,
} from '../shared/types.ts';

interface HudResponse {
  settings: ExtensionSettings;
  outboxCount: number;
  recentEvents: RawTelemetryEvent[];
}

function sendMsg<T>(message: RuntimeMessage): Promise<T> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (res: T) => resolve(res));
  });
}

export function App() {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [recentEvents, setRecentEvents] = useState<RawTelemetryEvent[]>([]);
  const [outboxCount, setOutboxCount] = useState(0);
  const [newDomain, setNewDomain] = useState('');
  const [newCategory, setNewCategory] =
    useState<TelemetryCategory>('distraction');
  const [savedMsg, setSavedMsg] = useState('');

  const load = useCallback(async () => {
    const res = await sendMsg<HudResponse>({ type: 'GET_HUD_STATE' });
    if (res) {
      setSettings(res.settings);
      setRecentEvents(res.recentEvents ?? []);
      setOutboxCount(res.outboxCount ?? 0);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!settings) {
    return <div className="page">Loading settings...</div>;
  }

  const persist = async (next: ExtensionSettings, label = 'Saved') => {
    setSettings(next);
    await saveSettings(next);
    setSavedMsg(label);
    window.setTimeout(() => setSavedMsg(''), 2000);
  };

  const handleAddRule = async () => {
    const clean = normalizeDomain(newDomain);
    if (!clean) return;
    const next: ExtensionSettings = {
      ...settings,
      rules: {
        ...settings.rules,
        [clean]: newCategory,
      },
    };
    setNewDomain('');
    await persist(next, `Added rule for ${clean}`);
  };

  const handleDeleteRule = async (domain: string) => {
    const nextRules = { ...settings.rules };
    delete nextRules[domain];
    await persist({ ...settings, rules: nextRules }, `Removed ${domain}`);
  };

  const handleResetDefaults = async () => {
    const fresh = createDefaultSettings();
    await persist(fresh, 'Reset to defaults');
  };

  return (
    <div className="page">
      <div className="header">
        <div>
          <h1>Tracka — Rules, YouTube Filter &amp; Telemetry</h1>
          <p className="sub">
            Track A extension settings, local privacy redaction, and raw event
            contract inspector.
          </p>
        </div>
        <div className="row-inline">
          {savedMsg && <span className="status-toast">{savedMsg}</span>}
          <button
            type="button"
            className="btn"
            onClick={() => void handleResetDefaults()}
          >
            Reset Defaults
          </button>
        </div>
      </div>

      <div className="grid-2">
        <div className="panel">
          <h2>Local Core &amp; Privacy Engine</h2>
          <div className="field">
            <label>Local Core URL (Track B)</label>
            <input
              type="text"
              value={settings.localCoreUrl}
              onChange={(e) =>
                void persist({ ...settings, localCoreUrl: e.target.value })
              }
            />
          </div>

          <div className="field">
            <label>Anti-Fake-Work Idle Threshold (seconds)</label>
            <input
              type="number"
              min={30}
              max={600}
              value={settings.fakeWorkIdleThresholdSec}
              onChange={(e) =>
                void persist({
                  ...settings,
                  fakeWorkIdleThresholdSec: Number(e.target.value) || 120,
                })
              }
            />
          </div>

          <div className="field">
            <label>Dynamic Escalation Window (minutes)</label>
            <input
              type="number"
              min={5}
              max={120}
              value={settings.escalationWindowMin}
              onChange={(e) =>
                void persist({
                  ...settings,
                  escalationWindowMin: Number(e.target.value) || 20,
                })
              }
            />
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={settings.privacyStrictMode}
              onChange={(e) =>
                void persist({
                  ...settings,
                  privacyStrictMode: e.target.checked,
                })
              }
            />
            Strict domain-only telemetry (never send full URL paths or window
            titles)
          </label>

          <div className="field">
            <label>Sensitive Domains (redacted before buffering)</label>
            <textarea
              value={settings.customSensitiveDomains.join(', ')}
              onChange={(e) =>
                void persist({
                  ...settings,
                  customSensitiveDomains: e.target.value
                    .split(',')
                    .map((s) => s.trim().toLowerCase())
                    .filter(Boolean),
                })
              }
            />
          </div>
        </div>

        <div className="panel">
          <h2>Context-Aware YouTube Filter</h2>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={settings.youtubeFilter.allowEducational}
              onChange={(e) =>
                void persist({
                  ...settings,
                  youtubeFilter: {
                    ...settings.youtubeFilter,
                    allowEducational: e.target.checked,
                  },
                })
              }
            />
            Allow educational / coding lectures automatically
          </label>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={settings.youtubeFilter.blockShorts}
              onChange={(e) =>
                void persist({
                  ...settings,
                  youtubeFilter: {
                    ...settings.youtubeFilter,
                    blockShorts: e.target.checked,
                  },
                })
              }
            />
            Intercept YouTube Shorts (/shorts/*)
          </label>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={settings.youtubeFilter.blockHomeFeed}
              onChange={(e) =>
                void persist({
                  ...settings,
                  youtubeFilter: {
                    ...settings.youtubeFilter,
                    blockHomeFeed: e.target.checked,
                  },
                })
              }
            />
            Intercept algorithmic YouTube Home &amp; Trending feeds
          </label>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={settings.youtubeFilter.hideSidebarRecommendations}
              onChange={(e) =>
                void persist({
                  ...settings,
                  youtubeFilter: {
                    ...settings.youtubeFilter,
                    hideSidebarRecommendations: e.target.checked,
                  },
                })
              }
            />
            Hide Shorts shelves &amp; sidebar recommendations in Focus Mode
          </label>

          <div className="field">
            <label>Allowlisted Educational Channels (comma-separated)</label>
            <textarea
              value={settings.youtubeFilter.allowlistedChannels.join(', ')}
              onChange={(e) =>
                void persist({
                  ...settings,
                  youtubeFilter: {
                    ...settings.youtubeFilter,
                    allowlistedChannels: e.target.value
                      .split(',')
                      .map((s) => s.trim().toLowerCase())
                      .filter(Boolean),
                  },
                })
              }
            />
          </div>
        </div>
      </div>

      <div className="panel">
        <h2>Cached Domain Rules ({Object.keys(settings.rules).length})</h2>
        <div className="row-inline">
          <input
            type="text"
            placeholder="e.g. coursera.org or reddit.com"
            value={newDomain}
            onChange={(e) => setNewDomain(e.target.value)}
          />
          <select
            value={newCategory}
            onChange={(e) =>
              setNewCategory(e.target.value as TelemetryCategory)
            }
            style={{ maxWidth: 180 }}
          >
            <option value="deep_work">deep_work</option>
            <option value="shallow">shallow</option>
            <option value="distraction">distraction</option>
          </select>
          <button
            type="button"
            className="btn btn-save"
            onClick={() => void handleAddRule()}
          >
            Add Rule
          </button>
        </div>

        <div className="rule-list">
          {Object.entries(settings.rules)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([domain, cat]) => (
              <div key={domain} className="rule-item">
                <span>
                  {domain}
                  <span className={`tag tag-${cat}`}>{cat}</span>
                </span>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => void handleDeleteRule(domain)}
                >
                  Remove
                </button>
              </div>
            ))}
        </div>
      </div>

      <div className="panel">
        <h2>
          Telemetry Contract Inspector (Outbox queued: {outboxCount} • Last{' '}
          {recentEvents.length} events)
        </h2>
        <pre>
          {recentEvents.length > 0
            ? JSON.stringify(recentEvents, null, 2)
            : 'No browser telemetry events captured yet. Browse a few tabs to inspect live redacted JSON events.'}
        </pre>
      </div>
    </div>
  );
}
