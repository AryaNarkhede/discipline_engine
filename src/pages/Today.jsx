import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Flame, Zap, Play, Pause, Timer, Activity, Sparkles } from 'lucide-react';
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
          cx="90" cy="90" r={radius}
          className="gauge-track"
          strokeWidth="10"
          strokeDasharray={`${arc} ${circumference}`}
          strokeDashoffset="0"
          transform="rotate(135 90 90)"
          strokeLinecap="round"
        />
        <motion.circle
          cx="90" cy="90" r={radius}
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
  if (!blocks?.length) return null;
  const totalDuration = blocks.reduce((s, b) => s + b.duration, 0);

  return (
    <div className="flex rounded-lg overflow-hidden h-6 bg-forge-bg/50">
      {blocks.map((b, i) => (
        <motion.div
          key={i}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ delay: i * 0.03, duration: 0.3 }}
          className="h-full relative group"
          style={{
            width: `${(b.duration / totalDuration) * 100}%`,
            backgroundColor: CATEGORY_COLORS[b.category],
            opacity: 0.8,
          }}
        >
          <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2 py-1 bg-forge-surface-2 rounded text-xs whitespace-nowrap opacity-0 group-hover:opacity-100 transition pointer-events-none z-10 border border-forge-border">
            {b.icon} {b.app} · {b.duration}m
          </div>
        </motion.div>
      ))}
    </div>
  );
}

export default function TodayPage() {
  const { state, dispatch } = useStore();
  const todayData = state.days[state.days.length - 1];

  const xpPct = state.xpNeeded > 0 ? (state.xpInLevel / state.xpNeeded) * 100 : 0;

  const focusRemaining = state.focusSession
    ? Math.max(0, state.focusSession.remaining)
    : null;
  const focusMinutes = focusRemaining !== null ? Math.floor(focusRemaining / 60) : 0;
  const focusSeconds = focusRemaining !== null ? focusRemaining % 60 : 0;

  const categoryLegend = useMemo(() => {
    if (!todayData?.categoryMinutes) return [];
    return Object.entries(todayData.categoryMinutes).map(([cat, mins]) => ({
      category: cat,
      minutes: mins,
      color: CATEGORY_COLORS[cat],
    }));
  }, [todayData]);

  return (
    <div className="space-y-6">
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
            label: 'Sparks',
            value: state.sparks,
            icon: <span className="text-lg">✨</span>,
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
        {/* ── Live Activity + Focus Session ── */}
        <div className="lg:col-span-2 space-y-6">
          {/* Live Activity Card */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="bg-forge-surface border border-forge-border rounded-2xl p-6"
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider flex items-center gap-2">
                <Activity size={14} /> Live Activity
              </h2>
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

            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-forge-surface-2 flex items-center justify-center text-3xl">
                {state.currentApp.icon}
              </div>
              <div className="flex-1">
                <p className="text-xl font-bold">{state.currentApp.name}</p>
                <div className="flex items-center gap-2 mt-1">
                  <span
                    className="px-2 py-0.5 rounded-md text-xs font-medium"
                    style={{
                      backgroundColor: CATEGORY_COLORS[state.currentApp.category] + '22',
                      color: CATEGORY_COLORS[state.currentApp.category],
                    }}
                  >
                    {state.currentApp.category}
                  </span>
                  <span className="text-xs text-forge-text-muted flex items-center gap-1">
                    <Timer size={12} />
                    {Math.floor(state.activityTimer * 3 / 60)}m {(state.activityTimer * 3) % 60}s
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
              {categoryLegend.map(c => (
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
                <p className="text-xs uppercase tracking-wider text-forge-text-muted mb-2">Focus Session (60× speed)</p>
                <p className="text-6xl font-extrabold font-mono tabular-nums">
                  {String(focusMinutes).padStart(2, '0')}:{String(focusSeconds).padStart(2, '0')}
                </p>
                <div className="mt-4 h-2 bg-forge-bg rounded-full overflow-hidden">
                  <motion.div
                    className="h-full rounded-full bg-gradient-to-r from-forge-accent to-forge-success"
                    style={{
                      width: `${((state.focusSession.duration - state.focusSession.remaining) / state.focusSession.duration) * 100}%`,
                    }}
                  />
                </div>
                <p className="text-xs text-forge-text-muted mt-2">
                  {Math.round(((state.focusSession.duration - state.focusSession.remaining) / state.focusSession.duration) * 100)}% complete
                </p>
              </div>
            ) : (
              <div className="text-center">
                <h3 className="text-lg font-semibold mb-2">Ready to focus?</h3>
                <p className="text-sm text-forge-text-muted mb-4">
                  Start a 25-minute focus session to earn XP and complete quests.
                </p>
                <button
                  onClick={() => dispatch({ type: 'START_FOCUS_SESSION', payload: { demoMode: true } })}
                  className="px-6 py-3 rounded-xl bg-gradient-to-r from-forge-accent to-purple-500 text-white font-semibold hover:opacity-90 transition cursor-pointer inline-flex items-center gap-2"
                >
                  <Play size={18} /> Start Focus Session
                </button>
              </div>
            )}
          </motion.div>
        </div>

        {/* ── Right Column: Focus Gauge ── */}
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
            <FocusGauge score={todayData?.focusScore ?? 0} />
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

          {/* Quick Stats */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="bg-forge-surface border border-forge-border rounded-2xl p-6"
          >
            <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider mb-4">
              Today's XP
            </h2>
            <p className="text-3xl font-extrabold bg-gradient-to-r from-forge-accent-light to-forge-success bg-clip-text text-transparent">
              +{todayData?.xpEarned ?? 0}
            </p>
            <p className="text-xs text-forge-text-muted mt-1">
              {todayData?.focusMinutes ?? 0} focused minutes
            </p>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
