import { useState } from 'react';
import { motion } from 'framer-motion';
import { Shield, Eye, EyeOff, Pause, Play, X, Plus, Lock } from 'lucide-react';
import { useStore } from '../lib/store';

function Toggle({ label, enabled, onToggle }) {
  return (
    <div className="flex items-center justify-between py-3">
      <span className="text-sm">{label}</span>
      <button
        onClick={onToggle}
        className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer
          ${enabled ? 'bg-forge-accent' : 'bg-forge-surface-2'}`}
      >
        <motion.div
          className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow"
          animate={{ left: enabled ? '22px' : '2px' }}
          transition={{ type: 'spring', stiffness: 500, damping: 30 }}
        />
      </button>
    </div>
  );
}

export default function PrivacyPage() {
  const { state, dispatch } = useStore();
  const [newBlock, setNewBlock] = useState('');

  const trackingCategories = [
    { key: 'trackDeepWork', label: 'Deep Work (code editors, design tools)' },
    { key: 'trackCommunication', label: 'Communication (Slack, email, Zoom)' },
    { key: 'trackLearning', label: 'Learning (docs, tutorials, notes)' },
    { key: 'trackDistraction', label: 'Distraction (social media, entertainment)' },
  ];

  // Build summary of what coach sees
  const todayData = state.days[state.days.length - 1];
  const coachSummary = {
    'Total active minutes': todayData?.totalMinutes ?? 0,
    'Focus minutes': todayData?.focusMinutes ?? 0,
    'Context switches': todayData?.contextSwitches ?? 0,
    'Focus score': todayData?.focusScore ?? 0,
    'Category breakdown': Object.entries(todayData?.categoryMinutes ?? {})
      .map(([k, v]) => `${k}: ${v}m`)
      .join(', '),
    'Session count': todayData?.blocks?.length ?? 0,
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 mb-2">
        <Shield size={20} className="text-forge-accent-light" />
        <h1 className="text-xl font-bold">Privacy & Controls</h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Tracking categories */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-forge-surface border border-forge-border rounded-2xl p-6"
        >
          <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider mb-4 flex items-center gap-2">
            <Eye size={14} /> Tracked Categories
          </h2>
          <p className="text-xs text-forge-text-muted mb-4">
            Choose which types of activity are tracked. Untracked categories are completely ignored.
          </p>
          <div className="divide-y divide-forge-border">
            {trackingCategories.map(({ key, label }) => (
              <Toggle
                key={key}
                label={label}
                enabled={state.privacy[key]}
                onToggle={() => dispatch({ type: 'TOGGLE_PRIVACY', payload: key })}
              />
            ))}
          </div>

          {/* Pause tracking */}
          <div className="mt-6 pt-4 border-t border-forge-border">
            <button
              onClick={() => dispatch({ type: 'TOGGLE_PRIVACY', payload: 'paused' })}
              className={`w-full flex items-center justify-center gap-2 py-3 rounded-xl font-medium transition cursor-pointer
                ${state.privacy.paused
                  ? 'bg-forge-success/15 text-forge-success'
                  : 'bg-forge-warning/15 text-forge-warning'
                }`}
            >
              {state.privacy.paused ? (
                <><Play size={16} /> Resume Tracking</>
              ) : (
                <><Pause size={16} /> Pause All Tracking</>
              )}
            </button>
          </div>
        </motion.div>

        {/* Blocklist */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="bg-forge-surface border border-forge-border rounded-2xl p-6"
        >
          <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider mb-4 flex items-center gap-2">
            <EyeOff size={14} /> Blocklist
          </h2>
          <p className="text-xs text-forge-text-muted mb-4">
            Apps and sites on this list are never tracked, even if their category is enabled.
          </p>

          <div className="space-y-2 mb-4">
            {state.privacy.blocklist.map(item => (
              <div
                key={item}
                className="flex items-center justify-between px-3 py-2 bg-forge-bg/50 rounded-xl"
              >
                <span className="text-sm">{item}</span>
                <button
                  onClick={() => dispatch({ type: 'REMOVE_BLOCKLIST_ITEM', payload: item })}
                  className="text-forge-text-muted hover:text-forge-danger transition cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (newBlock.trim()) {
                dispatch({ type: 'ADD_BLOCKLIST_ITEM', payload: newBlock.trim() });
                setNewBlock('');
              }
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={newBlock}
              onChange={(e) => setNewBlock(e.target.value)}
              placeholder="Add site or app…"
              className="flex-1 bg-forge-bg border border-forge-border rounded-xl px-4 py-2 text-sm text-forge-text placeholder:text-forge-text-muted/50 focus:outline-none focus:border-forge-accent"
            />
            <button
              type="submit"
              className="px-3 py-2 rounded-xl bg-forge-accent/15 text-forge-accent-light hover:bg-forge-accent/25 transition cursor-pointer"
            >
              <Plus size={16} />
            </button>
          </form>
        </motion.div>
      </div>

      {/* What the coach sees */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
        className="bg-forge-surface border border-forge-border rounded-2xl p-6"
      >
        <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider mb-4 flex items-center gap-2">
          <Lock size={14} /> What the Coach Sees
        </h2>
        <p className="text-xs text-forge-text-muted mb-4">
          The AI coach only receives aggregated summaries — never raw app names, URLs, or content.
          Here's exactly what gets sent:
        </p>
        <div className="bg-forge-bg/80 rounded-xl p-4 font-mono text-xs space-y-1 border border-forge-border">
          <p className="text-forge-accent-light mb-2">{'{'}</p>
          {Object.entries(coachSummary).map(([key, value]) => (
            <p key={key} className="pl-4">
              <span className="text-forge-accent-light">"{key}"</span>
              <span className="text-forge-text-muted">: </span>
              <span className="text-forge-success">
                {typeof value === 'string' ? `"${value}"` : value}
              </span>
              <span className="text-forge-text-muted">,</span>
            </p>
          ))}
          <p className="text-forge-accent-light">{'}'}</p>
        </div>
      </motion.div>
    </div>
  );
}
