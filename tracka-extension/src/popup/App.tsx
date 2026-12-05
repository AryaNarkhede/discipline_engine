import { useCallback, useEffect, useState } from 'react';
import { classifyDomain } from '../shared/classifier.ts';
import { extractDomain } from '../shared/privacy.ts';
import type {
  ActiveTimebox,
  ExtensionMode,
  ExtensionSettings,
  LocalStatsSnapshot,
  RuntimeMessage,
  TelemetryCategory,
} from '../shared/types.ts';

interface HudState {
  settings: ExtensionSettings;
  stats: LocalStatsSnapshot;
  timeboxes: Record<string, ActiveTimebox>;
  outboxCount: number;
}

function sendMsg<T>(message: RuntimeMessage): Promise<T> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (res: T) => resolve(res));
  });
}

export function App() {
  const [hud, setHud] = useState<HudState | null>(null);
  const [currentDomain, setCurrentDomain] = useState<string>('');
  const [syncing, setSyncing] = useState(false);

  const refresh = useCallback(async () => {
    const [state, tabs] = await Promise.all([
      sendMsg<HudState>({ type: 'GET_HUD_STATE' }),
      chrome.tabs.query({ active: true, currentWindow: true }),
    ]);
    if (state) setHud(state);
    const activeUrl = tabs[0]?.url ?? '';
    const domain = extractDomain(activeUrl);
    if (domain && domain !== 'browser.internal') {
      setCurrentDomain(domain);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => {
      void refresh();
    }, 2000);
    return () => window.clearInterval(id);
  }, [refresh]);

  if (!hud) {
    return <div className="hud">Loading Tracka HUD...</div>;
  }

  const { settings, stats, timeboxes, outboxCount } = hud;
  const activeDomainCategory = currentDomain
    ? classifyDomain(currentDomain, settings.rules)
    : 'uncategorized';

  const activeTimeboxList = Object.values(timeboxes);

  const handleSetMode = async (mode: ExtensionMode) => {
    await sendMsg({ type: 'SET_MODE', mode, breakDurationMin: 10 });
    await refresh();
  };

  const handleSetCategory = async (category: TelemetryCategory) => {
    if (!currentDomain) return;
    await sendMsg({
      type: 'SET_DOMAIN_RULE',
      domain: currentDomain,
      category,
    });
    await refresh();
  };

  const handleEndTimebox = async (domain: string) => {
    await sendMsg({ type: 'END_TIMEBOX', domain });
    await refresh();
  };

  const handleSync = async () => {
    setSyncing(true);
    await sendMsg({ type: 'FORCE_SYNC' });
    await refresh();
    setSyncing(false);
  };

  const breakRemainingMin =
    settings.mode === 'break' && settings.breakEndsAt
      ? Math.max(0, Math.ceil((settings.breakEndsAt - Date.now()) / 60_000))
      : 0;

  return (
    <div className="hud">
      <div className="header">
        <div className="brand">
          <span className="brand-dot" />
          <span className="brand-title">Tracka</span>
        </div>
        <span className={`conn-pill ${stats.localCoreConnected ? 'online' : ''}`}>
          {stats.localCoreConnected
            ? 'Local Core :47291'
            : `Local Buffer (${outboxCount})`}
        </span>
      </div>

      <div className="mode-bar">
        <button
          type="button"
          className={`mode-btn ${settings.mode === 'focus' ? 'active-focus' : ''}`}
          onClick={() => void handleSetMode('focus')}
        >
          Focus Mode
        </button>
        <button
          type="button"
          className={`mode-btn ${settings.mode === 'break' ? 'active-break' : ''}`}
          onClick={() => void handleSetMode('break')}
        >
          {settings.mode === 'break'
            ? `Break (${breakRemainingMin}m)`
            : `Vault (${stats.guiltFreeVaultMins}m)`}
        </button>
        <button
          type="button"
          className={`mode-btn ${settings.mode === 'paused' ? 'active-paused' : ''}`}
          onClick={() => void handleSetMode('paused')}
        >
          Pause
        </button>
      </div>

      <div className="card meter-row">
        <div>
          <div className="meter-head">
            <span className="meter-label">Focus Score (5m window)</span>
            <span className="meter-val">{stats.focusScore} / 100</span>
          </div>
          <div className="track">
            <div
              className="fill-focus"
              style={{ width: `${stats.focusScore}%` }}
            />
          </div>
        </div>

        <div>
          <div className="meter-head">
            <span className="meter-label">Flow Integrity (Attention Residue)</span>
            <span className="meter-val">{stats.flowIntegrity}%</span>
          </div>
          <div className="track">
            <div
              className="fill-flow"
              style={{ width: `${stats.flowIntegrity}%` }}
            />
          </div>
        </div>

        {stats.isFakeWorkDetected && (
          <div className="fake-work-banner">
            Passive/Idle detected — XP gain paused until real scroll or input
            resumes.
          </div>
        )}
      </div>

      <div className="stats-grid">
        <div className="stat-box">
          <div className="stat-k">Deep Work Today</div>
          <div className="stat-v">{stats.deepWorkMinsToday.toFixed(1)} min</div>
        </div>
        <div className="stat-box">
          <div className="stat-k">XP Earned</div>
          <div className="stat-v">{stats.xpEarnedToday} XP</div>
        </div>
        <div className="stat-box">
          <div className="stat-k">Friction Gates</div>
          <div className="stat-v">{stats.blockedAttemptsToday} intercepted</div>
        </div>
        <div className="stat-box">
          <div className="stat-k">Tab Velocity</div>
          <div className="stat-v">{stats.tabSwitchesPerMin} / min</div>
        </div>
      </div>

      {currentDomain && (
        <div className="card">
          <div className="section-title">Current Tab Rule</div>
          <div className="domain-row">
            <span className="domain-name">{currentDomain}</span>
          </div>
          <div className="cat-pills">
            <button
              type="button"
              className={`cat-btn ${activeDomainCategory === 'deep_work' ? 'selected' : ''}`}
              onClick={() => void handleSetCategory('deep_work')}
            >
              Deep Work
            </button>
            <button
              type="button"
              className={`cat-btn ${activeDomainCategory === 'shallow' ? 'selected' : ''}`}
              onClick={() => void handleSetCategory('shallow')}
            >
              Shallow
            </button>
            <button
              type="button"
              className={`cat-btn ${activeDomainCategory === 'distraction' ? 'selected' : ''}`}
              onClick={() => void handleSetCategory('distraction')}
            >
              Distraction
            </button>
          </div>
        </div>
      )}

      {activeTimeboxList.length > 0 && (
        <div className="card">
          <div className="section-title">Active Intent Timeboxes</div>
          {activeTimeboxList.map((box) => {
            const minsLeft = Math.max(
              1,
              Math.ceil((box.expiresAt - Date.now()) / 60_000),
            );
            return (
              <div key={box.domain} className="timebox-item">
                <span>
                  <strong>{box.domain}</strong> ({minsLeft}m left)
                </span>
                <button
                  type="button"
                  className="btn-mini"
                  onClick={() => void handleEndTimebox(box.domain)}
                >
                  Lock Now
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="footer">
        <button
          type="button"
          className="footer-btn"
          onClick={() => void handleSync()}
          disabled={syncing}
        >
          {syncing ? 'Syncing...' : 'Sync Local Core'}
        </button>
        <button
          type="button"
          className="footer-btn"
          onClick={() => chrome.runtime.openOptionsPage()}
        >
          Rules &amp; Telemetry
        </button>
      </div>
    </div>
  );
}
