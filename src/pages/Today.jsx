import { useMemo, useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Flame,
  Zap,
  Play,
  Pause,
  Timer,
  Activity,
  Sparkles,
  Coffee,
  AlertTriangle,
  ShieldAlert,
  Swords,
  Gauge,
  Bell,
} from 'lucide-react';
import { useStore } from '../lib/store';
import { CATEGORY_COLORS } from '../lib/mockData';

// ── Focus Score Gauge ────────────────────────────────────────
function FocusGauge({ score }) {
  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  const arc = circumference * 0.75; // 270° arc
  const offset = arc - (score / 100) * arc;
  const color = score >= 70 ? '#22c55e' : score >= 40 ? '#f59e0b' : '#ef4444';

  return (
    <div className="relative flex items-center justify-center">
      <svg width="180" height="180" viewBox="0 0 180 180">
        <circle
          cx="90"
          cy="90"
          r={radius}
          className="gauge-track"
          strokeWidth="10"
          strokeDasharray={`${arc} ${circumference}`}
          strokeDashoffset="0"
          transform="rotate(135 90 90)"
          strokeLinecap="round"
        />
        <motion.circle
          cx="90"
          cy="90"
          r={radius}
          className="gauge-fill"
          stroke={color}
          strokeWidth="10"
          strokeDasharray={`${arc} ${circumference}`}
          initial={{ strokeDashoffset: arc }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 1.5, ease: 'easeOut' }}
          transform="rotate(135 90 90)"
        />
      </svg>
      <div className="absolute text-center">
        <motion.span
          key={score}
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="text-4xl font-extrabold"
          style={{ color }}
        >
          {score}
        </motion.span>
        <p className="text-xs text-forge-text-muted mt-1">Focus Score</p>
      </div>
    </div>
  );
}

// ── Timeline Bar ─────────────────────────────────────────────
function TimelineBar({ blocks }) {
  if (!blocks?.length) {
    return (
      <div className="h-6 rounded-lg bg-forge-bg/50 flex items-center justify-center text-xs text-forge-text-muted">
        Waiting for active time to appear in today's timeline
      </div>
    );
  }
  const totalDuration = blocks.reduce((s, b) => s + b.duration, 0);

  return (
    <div className="flex rounded-lg overflow-hidden h-6 bg-forge-bg/50">
      {blocks.map((b, i) => (
        <motion.div
          key={i}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ delay: Math.min(i, 10) * 0.03, duration: 0.3 }}
          className="h-full relative group"
          style={{
            width: `${(b.duration / totalDuration) * 100}%`,
            backgroundColor: CATEGORY_COLORS[b.category],
            opacity: 0.8,
          }}
        >
          <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2 py-1 bg-forge-surface-2 rounded text-xs whitespace-nowrap opacity-0 group-hover:opacity-100 transition pointer-events-none z-10 border border-forge-border">
            {b.icon} {b.app} · {Number(b.duration.toFixed(1))}m{b.focusScore !== undefined ? ` · Score ${b.focusScore}` : ''}
          </div>
        </motion.div>
      ))}
    </div>
  );
}

export default function TodayPage() {
  const { state, dispatch, actions } = useStore();
  const local = state.simulationActive ? null : state.localSnapshot;
  const snapshot = local ?? state.liveHud;
  const recorded = local ? local.pending_sync_count + local.synced_count : 0;
  const app = local
    ? { name: recorded ? local.current_app : 'Waiting for first activity', category: recorded ? local.category : 'No samples', icon: recorded ? local.icon : '⌛' }
    : state.currentApp;
  const day = !state.user && local?.today;
  const categorySeconds = day?.category_seconds;
  const todayData = day ? {
    categoryMinutes: Object.fromEntries(Object.entries(categorySeconds).map(([cat, sec]) => [cat, Math.round(sec / 60)])),
    totalMinutes: Math.round(Object.values(categorySeconds).reduce((a, b) => a + b, 0) / 60),
    focusMinutes: Math.round(((categorySeconds['Deep work'] ?? 0) + (categorySeconds.Learning ?? 0)) / 60),
    contextSwitches: day.context_switches,
    xpEarned: local.xp_today,
    blocks: day.blocks.map(b => ({ category: b.category, app: b.category, duration: b.seconds / 60 })),
  } : state.days[state.days.length - 1];
  const [vaultError, setVaultError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [notifPerm, setNotifPerm] = useState(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  useEffect(() => {
    if (!state.breakActiveUntil) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [state.breakActiveUntil]);

  const breakRemainingSec = state.breakActiveUntil
    ? Math.max(0, Math.floor((new Date(state.breakActiveUntil).getTime() - nowMs) / 1000))
    : 0;
  const isBreakActive = breakRemainingSec > 0;

  const xpPct = state.xpNeeded > 0 ? (state.xpInLevel / state.xpNeeded) * 100 : 0;
  const focusScore = snapshot?.focus_score ?? todayData?.focusScore ?? 0;
  const flowIntegrity = snapshot?.flow_integrity ?? 100;
  const isFakeWork = Boolean(snapshot?.is_fake_work);
  const fatigueFlagged = Boolean(snapshot?.fatigue_flagged);
  const fatigueAlert = snapshot?.fatigue_alert;

  const focusRemaining = state.focusSession ? Math.max(0, state.focusSession.remaining) : null;
  const focusMinutes = focusRemaining !== null ? Math.floor(focusRemaining / 60) : 0;
  const focusSeconds = focusRemaining !== null ? focusRemaining % 60 : 0;

  const boss = state.boss || { name: 'Ship the Dashboard', maxHP: 120, currentHP: 75, defeated: false };
  const bossDepletedPct = boss.maxHP > 0 ? Math.round(((boss.maxHP - boss.currentHP) / boss.maxHP) * 100) : 0;

  const categoryLegend = useMemo(() => {
    if (!todayData?.categoryMinutes) return [];
    return Object.entries(todayData.categoryMinutes).map(([cat, mins]) => ({
      category: cat,
      minutes: mins,
      color: CATEGORY_COLORS[cat],
    }));
  }, [todayData]);

  const handleVaultBreak = async (mins) => {
    setVaultError('');
    try {
      await actions.startVaultBreak(mins);
    } catch (err) {
      setVaultError(err.message);
    }
  };

  return (
    <div className="space-y-6">
      {/* ── Active Guilt-Free Break Banner ── */}
      {isBreakActive && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-forge-success/10 border border-forge-success/30 rounded-2xl px-5 py-4 flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3">
            <Coffee size={22} className="text-forge-success shrink-0" />
            <div>
              <p className="text-sm font-semibold text-forge-success">
                Guilt-Free Break Mode Active — Friction Gates Paused
              </p>
              <p className="text-xs text-forge-text-muted">
                You earned this rest. Step away or browse freely without losing your streak.
              </p>
            </div>
          </div>
          <span className="text-xl font-bold font-mono text-forge-success tabular-nums">
            {String(Math.floor(breakRemainingSec / 60)).padStart(2, '0')}:
            {String(breakRemainingSec % 60).padStart(2, '0')}
          </span>
        </motion.div>
      )}

      {/* ── Predictive Fatigue Nudge Banner ── */}
      {(fatigueFlagged || fatigueAlert) && !isBreakActive && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-forge-warning/10 border border-forge-warning/30 rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3">
            <AlertTriangle size={20} className="text-forge-warning shrink-0" />
            <div>
              <p className="text-sm font-semibold text-forge-warning">Predictive Fatigue Nudge</p>
              <p className="text-xs text-forge-text-muted">
                {fatigueAlert ||
                  'Focus velocity dropped and context-switching spiked. Reset before doomscrolling starts.'}
              </p>
            </div>
          </div>
          {(state.guiltFreeVaultMins ?? 0) >= 5 && (
            <button
              onClick={() => handleVaultBreak(Math.min(10, state.guiltFreeVaultMins))}
              className="px-4 py-2 rounded-xl bg-forge-warning text-black text-xs font-bold hover:opacity-90 transition cursor-pointer"
            >
              Take {Math.min(10, state.guiltFreeVaultMins)}m Guilt-Free Break
            </button>
          )}
        </motion.div>
      )}

      {/* ── Header Stats ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          {
            label: 'Level',
            value: state.level,
            icon: <Sparkles size={18} className="text-forge-accent-light" />,
            sub: `${state.xpInLevel} / ${state.xpNeeded} XP`,
            bar: xpPct,
          },
          {
            label: 'Total XP',
            value: state.totalXP.toLocaleString(),
            icon: <Zap size={18} className="text-yellow-400" />,
          },
          {
            label: 'Streak',
            value: `${state.streak} days`,
            icon: <Flame size={18} className="text-orange-400" />,
            sub: `${state.freezeTokens} freeze tokens`,
          },
          {
            label: 'Guilt-Free Vault',
            value: `${state.guiltFreeVaultMins ?? 0}m`,
            icon: <Coffee size={18} className="text-forge-success" />,
            sub: `${state.sparks} Sparks earned`,
          },
        ].map((stat) => (
          <motion.div
            key={stat.label}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-forge-surface border border-forge-border rounded-2xl p-4"
          >
            <div className="flex items-center gap-2 text-forge-text-muted text-xs font-medium mb-2">
              {stat.icon} {stat.label}
            </div>
            <p className="text-2xl font-bold">{stat.value}</p>
            {stat.sub && <p className="text-xs text-forge-text-muted mt-1">{stat.sub}</p>}
            {stat.bar !== undefined && (
              <div className="mt-2 h-1.5 bg-forge-bg rounded-full overflow-hidden">
                <motion.div
                  className="h-full rounded-full bg-gradient-to-r from-forge-accent to-purple-500"
                  initial={{ width: 0 }}
                  animate={{ width: `${stat.bar}%` }}
                  transition={{ duration: 1, ease: 'easeOut' }}
                />
              </div>
            )}
          </motion.div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* ── Live Activity + Timeline + Focus Session ── */}
        <div className="lg:col-span-2 space-y-6">
          {/* Live Activity Card */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="bg-forge-surface border border-forge-border rounded-2xl p-6"
          >
            <div className="flex items-center justify-between mb-4 gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider flex items-center gap-2">
                  <Activity size={14} /> {state.simulationActive ? 'Simulated activity' : local ? 'Recorded activity' : 'Activity preview'}
                </h2>
                {state.privacy.paused && (
                  <span className="px-2 py-0.5 rounded-md bg-forge-warning/15 text-forge-warning text-[11px] font-semibold">
                    Tracking Paused
                  </span>
                )}
                {isFakeWork && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-forge-danger/15 text-forge-danger text-[11px] font-semibold">
                    <ShieldAlert size={12} /> Fake Work Detected (XP Paused)
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {notifPerm === 'default' && (
                  <button
                    onClick={async () => {
                      const res = await Notification.requestPermission();
                      setNotifPerm(res);
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-forge-surface-2 text-forge-text-muted hover:text-forge-text text-xs transition cursor-pointer"
                    title="Enable desktop fatigue nudges"
                  >
                    <Bell size={12} /> Enable Alerts
                  </button>
                )}
                <button
                  onClick={() => dispatch({ type: 'TOGGLE_SIMULATION' })}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer
                    ${state.simulationActive
                      ? 'bg-forge-success/15 text-forge-success'
                      : 'bg-forge-surface-2 text-forge-text-muted hover:text-forge-text'
                    }`}
                >
                  {state.simulationActive ? <Pause size={12} /> : <Play size={12} />}
                  {state.simulationActive ? 'Simulating…' : 'Simulate Activity'}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-forge-surface-2 flex items-center justify-center text-3xl">
                {app.icon}
              </div>
              <div className="flex-1">
                <p className="text-xl font-bold">{app.name}</p>
                <div className="flex items-center gap-2 mt-1">
                  <span
                    className="px-2 py-0.5 rounded-md text-xs font-medium"
                    style={{
                      backgroundColor: (CATEGORY_COLORS[app.category] || '#6366f1') + '22',
                      color: CATEGORY_COLORS[app.category] || '#818cf8',
                    }}
                  >
                    {app.category}
                  </span>
                  <span className="text-xs text-forge-text-muted flex items-center gap-1">
                    <Timer size={12} />
                    {local
                      ? `${recorded} samples · ${local.last_event_at ? new Date(local.last_event_at).toLocaleString() : 'Waiting for timestamp'}`
                      : state.simulationActive ? '1 simulated minute per update' : 'Local recorder offline'}
                  </span>
                </div>
              </div>
              {state.simulationActive && (
                <div className="w-3 h-3 rounded-full bg-forge-success animate-pulse" />
              )}
            </div>
          </motion.div>

          {/* Timeline */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
            className="bg-forge-surface border border-forge-border rounded-2xl p-6"
          >
            <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider mb-4">
              Today's Timeline
            </h2>
            <TimelineBar blocks={todayData?.blocks} />
            <div className="flex gap-4 mt-3 flex-wrap">
              {categoryLegend.map((c) => (
                <div key={c.category} className="flex items-center gap-1.5 text-xs text-forge-text-muted">
                  <div className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: c.color }} />
                  {c.category}: {c.minutes}m
                </div>
              ))}
            </div>
          </motion.div>

          {/* Focus Session */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className={`bg-forge-surface border rounded-2xl p-6 transition-all
              ${state.focusSession ? 'border-forge-accent pulse-glow' : 'border-forge-border'}`}
          >
            {state.focusSession ? (
              <div className="text-center">
                <p className="text-xs uppercase tracking-wider text-forge-text-muted mb-2">
                  {state.focusSession.demoMode ? 'Focus Session (60× demo speed)' : 'Focus Session'}
                </p>
                <p className="text-6xl font-extrabold font-mono tabular-nums">
                  {String(focusMinutes).padStart(2, '0')}:{String(focusSeconds).padStart(2, '0')}
                </p>
                <div className="mt-4 h-2 bg-forge-bg rounded-full overflow-hidden">
                  <motion.div
                    className="h-full rounded-full bg-gradient-to-r from-forge-accent to-forge-success"
                    style={{
                      width: `${
                        ((state.focusSession.duration - state.focusSession.remaining) /
                          state.focusSession.duration) *
                        100
                      }%`,
                    }}
                  />
                </div>
                <p className="text-xs text-forge-text-muted mt-2">
                  {Math.round(
                    ((state.focusSession.duration - state.focusSession.remaining) /
                      state.focusSession.duration) *
                      100
                  )}
                  % complete
                </p>
              </div>
            ) : (
              <div className="text-center">
                <h3 className="text-lg font-semibold mb-2">Ready to focus?</h3>
                <p className="text-sm text-forge-text-muted mb-4">
                  Start a 25-minute focus block to deal Boss damage, earn XP, and bank Guilt-Free Vault minutes.
                </p>
                <button
                  onClick={() => dispatch({ type: 'START_FOCUS_SESSION', payload: { demoMode: !state.user || state.simulationActive } })}
                  className="px-6 py-3 rounded-xl bg-gradient-to-r from-forge-accent to-purple-500 text-white font-semibold hover:opacity-90 transition cursor-pointer inline-flex items-center gap-2"
                >
                  <Play size={18} /> Start Focus Session
                </button>
              </div>
            )}
          </motion.div>
        </div>

        {/* ── Right Column: Focus Gauge, Flow Integrity, Boss HUD, Vault ── */}
        <div className="space-y-6">
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.25 }}
            className="bg-forge-surface border border-forge-border rounded-2xl p-6 flex flex-col items-center"
          >
            <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider mb-4 self-start">
              Focus Score
            </h2>
            <FocusGauge score={focusScore} />

            {/* Attention Residue / Flow Integrity Meter */}
            <div className="w-full mt-4 pt-4 border-t border-forge-border">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-forge-text-muted flex items-center gap-1.5">
                  <Gauge size={13} className="text-forge-accent-light" /> Flow Integrity (Anti-Residue)
                </span>
                <span className="font-bold">{flowIntegrity}%</span>
              </div>
              <div className="h-2 bg-forge-bg rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${flowIntegrity}%`,
                    backgroundColor:
                      flowIntegrity >= 70 ? '#22c55e' : flowIntegrity >= 45 ? '#f59e0b' : '#ef4444',
                  }}
                />
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 w-full text-center">
              <div className="bg-forge-bg/50 rounded-xl p-3">
                <p className="text-lg font-bold">{todayData?.totalMinutes ?? 0}m</p>
                <p className="text-[10px] text-forge-text-muted">Active Time</p>
              </div>
              <div className="bg-forge-bg/50 rounded-xl p-3">
                <p className="text-lg font-bold">{todayData?.contextSwitches ?? 0}</p>
                <p className="text-[10px] text-forge-text-muted">Context Switches</p>
              </div>
            </div>
          </motion.div>

          {/* Guilt-Free Time Vault */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="bg-forge-surface border border-forge-border rounded-2xl p-6"
          >
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider flex items-center gap-1.5">
                <Coffee size={14} className="text-forge-success" /> Guilt-Free Vault
              </h2>
              <span className="text-lg font-extrabold text-forge-success">
                {state.guiltFreeVaultMins ?? 0}m
              </span>
            </div>
            <p className="text-xs text-forge-text-muted mb-3">
              Cash in earned break minutes to pause friction gates with zero guilt.
            </p>
            <div className="grid grid-cols-3 gap-2">
              {[5, 10, 15].map((mins) => (
                <button
                  key={mins}
                  disabled={(state.guiltFreeVaultMins ?? 0) < mins || isBreakActive}
                  onClick={() => handleVaultBreak(mins)}
                  className="py-2 rounded-xl bg-forge-success/10 border border-forge-success/20 text-forge-success text-xs font-semibold hover:bg-forge-success/20 transition disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  {mins}m Break
                </button>
              ))}
            </div>
            {vaultError && <p className="text-xs text-forge-danger mt-2">{vaultError}</p>}
          </motion.div>

          {/* Active Boss Fight Mini-HUD */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.35 }}
            className="bg-forge-surface border border-forge-border rounded-2xl p-6"
          >
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider flex items-center gap-1.5">
                <Swords size={14} className="text-forge-danger" /> Active Boss
              </h2>
              <span className="text-xs text-forge-danger font-semibold">
                {boss.defeated ? 'Defeated 🎉' : `${boss.currentHP}/${boss.maxHP} HP left`}
              </span>
            </div>
            <p className="text-sm font-semibold mb-2 truncate">{boss.name}</p>
            <div className="h-2.5 bg-forge-bg rounded-full overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-forge-danger to-red-400 transition-all duration-500"
                style={{ width: `${100 - bossDepletedPct}%` }}
              />
            </div>
            <p className="text-[11px] text-forge-text-muted mt-2">
              +{todayData?.xpEarned ?? 0} XP earned today · {todayData?.focusMinutes ?? 0}m focused
            </p>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
