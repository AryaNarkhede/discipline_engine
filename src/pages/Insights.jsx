import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { BarChart3, TrendingUp } from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  LineChart, Line, Area, AreaChart,
} from 'recharts';
import { useStore } from '../lib/store';
import { buildHeatmapData, CATEGORY_COLORS } from '../lib/mockData';

// ── Custom tooltip ──────────────────────────────────────────
function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-forge-surface-2 border border-forge-border rounded-xl px-3 py-2 text-xs shadow-xl">
      <p className="font-semibold text-forge-text mb-1">{label}</p>
      {payload.map((p, i) => (
        <p key={i} style={{ color: p.color || p.fill }}>
          {p.name}: {Math.round(p.value)}
          {p.name === 'Focus Score' ? ' / 100' : ' min'}
        </p>
      ))}
    </div>
  );
}

// ── Heatmap cell ─────────────────────────────────────────────
function HeatmapCell({ value, maxValue, day, hour }) {
  const intensity = maxValue > 0 ? value / maxValue : 0;
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.5 }}
      animate={{ opacity: 1, scale: 1 }}
      className="w-full aspect-square rounded-sm relative group cursor-default"
      style={{
        backgroundColor: intensity > 0
          ? `rgba(99, 102, 241, ${0.1 + intensity * 0.8})`
          : 'rgba(30, 40, 70, 0.3)',
      }}
    >
      <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 px-2 py-1 bg-forge-surface-2 rounded text-[10px] whitespace-nowrap opacity-0 group-hover:opacity-100 transition pointer-events-none z-10 border border-forge-border">
        {day} {hour}: {value}m focus
      </div>
    </motion.div>
  );
}

export default function InsightsPage() {
  const { state } = useStore();

  // Category bar chart data (last 14 days)
  const categoryBarData = useMemo(() =>
    state.days.map(d => ({
      date: d.date.slice(5), // MM-DD
      'Deep work': d.categoryMinutes['Deep work'] || 0,
      Communication: d.categoryMinutes.Communication || 0,
      Learning: d.categoryMinutes.Learning || 0,
      Distraction: d.categoryMinutes.Distraction || 0,
    })),
    [state.days]
  );

  // Focus score trend
  const trendData = useMemo(() =>
    state.days.map(d => ({
      date: d.date.slice(5),
      score: d.focusScore,
    })),
    [state.days]
  );

  // Heatmap
  const heatmap = useMemo(() => buildHeatmapData(state.days), [state.days]);
  const maxHeatVal = Math.max(...heatmap.map(h => h.value), 1);
  const hours = [...new Set(heatmap.map(h => h.hourNum))].sort((a, b) => a - b);
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 mb-2">
        <BarChart3 size={20} className="text-forge-accent-light" />
        <h1 className="text-xl font-bold">Insights</h1>
        <span className="text-xs text-forge-text-muted ml-2">
          Last 14 days · {state.user ? 'Account history' : 'Dashboard preview'}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Focus Score Trend */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-forge-surface border border-forge-border rounded-2xl p-6"
        >
          <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider mb-4 flex items-center gap-2">
            <TrendingUp size={14} /> Focus Score Trend
          </h2>
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={trendData}>
              <defs>
                <linearGradient id="scoreGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366f1" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} />
              <Tooltip content={<CustomTooltip />} />
              <Area
                type="monotone"
                dataKey="score"
                stroke="#6366f1"
                strokeWidth={2}
                fill="url(#scoreGrad)"
                name="Focus Score"
              />
            </AreaChart>
          </ResponsiveContainer>
        </motion.div>

        {/* Time by Category */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="bg-forge-surface border border-forge-border rounded-2xl p-6"
        >
          <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider mb-4">
            Time by Category
          </h2>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={categoryBarData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip content={<CustomTooltip />} />
              <Bar dataKey="Deep work" stackId="a" fill={CATEGORY_COLORS['Deep work']} radius={[0, 0, 0, 0]} />
              <Bar dataKey="Communication" stackId="a" fill={CATEGORY_COLORS.Communication} />
              <Bar dataKey="Learning" stackId="a" fill={CATEGORY_COLORS.Learning} />
              <Bar dataKey="Distraction" stackId="a" fill={CATEGORY_COLORS.Distraction} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
          <div className="flex gap-4 mt-3 flex-wrap justify-center">
            {Object.entries(CATEGORY_COLORS).map(([cat, color]) => (
              <div key={cat} className="flex items-center gap-1.5 text-xs text-forge-text-muted">
                <div className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: color }} />
                {cat}
              </div>
            ))}
          </div>
        </motion.div>
      </div>

      {/* Heatmap */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
        className="bg-forge-surface border border-forge-border rounded-2xl p-6"
      >
        <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider mb-4">
          Focus Heatmap — Hour × Weekday
        </h2>
        <div className="overflow-x-auto">
          <div className="min-w-[500px]">
            {/* Header row */}
            <div className="grid gap-1 mb-1" style={{ gridTemplateColumns: `50px repeat(${weekdays.length}, 1fr)` }}>
              <div />
              {weekdays.map(d => (
                <div key={d} className="text-center text-[10px] text-forge-text-muted font-medium">{d}</div>
              ))}
            </div>
            {/* Data rows */}
            {hours.map(hour => (
              <div
                key={hour}
                className="grid gap-1 mb-1"
                style={{ gridTemplateColumns: `50px repeat(${weekdays.length}, 1fr)` }}
              >
                <div className="text-[10px] text-forge-text-muted flex items-center">{hour}:00</div>
                {weekdays.map((day, dayIdx) => {
                  const cell = heatmap.find(h => h.hourNum === hour && h.dayNum === dayIdx);
                  return (
                    <HeatmapCell
                      key={`${hour}-${dayIdx}`}
                      value={cell?.value ?? 0}
                      maxValue={maxHeatVal}
                      day={day}
                      hour={`${hour}:00`}
                    />
                  );
                })}
              </div>
            ))}
            {/* Legend */}
            <div className="flex items-center gap-2 mt-3 justify-end text-[10px] text-forge-text-muted">
              <span>Less</span>
              {[0.1, 0.3, 0.5, 0.7, 0.9].map(i => (
                <div
                  key={i}
                  className="w-3 h-3 rounded-sm"
                  style={{ backgroundColor: `rgba(99, 102, 241, ${i})` }}
                />
              ))}
              <span>More</span>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
