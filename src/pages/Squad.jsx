import { motion } from 'framer-motion';
import { Users, Trophy, Swords, Target } from 'lucide-react';
import { useStore } from '../lib/store';
import { SQUAD_MEMBERS } from '../lib/mockData';

export default function SquadPage() {
  const { state } = useStore();

  const backendSquad = state.user && state.squad?.members?.length ? state.squad : null;

  // Co-op boss: shared progress bar
  const coopBossName = backendSquad?.coop_boss_name || 'Sprint Dragon';
  const coopBossMax = backendSquad?.coop_boss_max_mins || 600;
  const coopBossProgress = backendSquad?.coop_boss_progress_mins ?? 420;

  // Your rank in the squad
  const myGoalPct = Math.min(
    100,
    Math.round((state.days.slice(-7).reduce((s, d) => s + d.focusMinutes, 0) / 700) * 100)
  );
  const allMembers = backendSquad
    ? backendSquad.members.map((m) => ({
        name: m.username,
        avatar: m.avatar,
        role: m.role,
        goalPct: m.goal_pct,
        isYou: m.is_you,
      }))
    : [
        { name: 'You', avatar: '🧑', goalPct: myGoalPct, role: 'Engineer', isYou: true },
        ...SQUAD_MEMBERS.map((m) => ({ ...m, isYou: false })),
      ].sort((a, b) => b.goalPct - a.goalPct);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 mb-2">
        <Users size={20} className="text-forge-accent-light" />
        <h1 className="text-xl font-bold">Squad</h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Leaderboard */}
        <div className="lg:col-span-2">
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-forge-surface border border-forge-border rounded-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-forge-border">
              <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider flex items-center gap-2">
                <Trophy size={14} /> Weekly Leaderboard
              </h2>
              <p className="text-xs text-forge-text-muted mt-1">
                Score = % of personal goal · Activity details are private
              </p>
            </div>
            <div className="divide-y divide-forge-border">
              {allMembers.map((member, i) => (
                <motion.div
                  key={member.name}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.05 }}
                  className={`flex items-center gap-4 px-6 py-4 transition
                    ${member.isYou ? 'bg-forge-accent/5' : 'hover:bg-forge-surface-2'}`}
                >
                  {/* Rank */}
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold shrink-0
                    ${i === 0 ? 'bg-yellow-500/20 text-yellow-400' :
                      i === 1 ? 'bg-gray-400/20 text-gray-300' :
                        i === 2 ? 'bg-amber-600/20 text-amber-500' :
                          'bg-forge-surface-2 text-forge-text-muted'}`}
                  >
                    {i + 1}
                  </div>

                  {/* Avatar + Name */}
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <span className="text-2xl">{member.avatar}</span>
                    <div className="min-w-0">
                      <p className={`font-semibold text-sm truncate ${member.isYou ? 'text-forge-accent-light' : ''}`}>
                        {member.name}
                        {member.isYou && (
                          <span className="ml-2 text-[10px] px-1.5 py-0.5 bg-forge-accent/20 text-forge-accent-light rounded-md">
                            YOU
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-forge-text-muted">{member.role}</p>
                    </div>
                  </div>

                  {/* Goal % */}
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="w-24 h-2 bg-forge-bg rounded-full overflow-hidden">
                      <motion.div
                        className="h-full rounded-full"
                        initial={{ width: 0 }}
                        animate={{ width: `${member.goalPct}%` }}
                        transition={{ duration: 1, delay: i * 0.1 }}
                        style={{
                          background: member.goalPct >= 80
                            ? 'linear-gradient(to right, #22c55e, #16a34a)'
                            : member.goalPct >= 60
                              ? 'linear-gradient(to right, #6366f1, #818cf8)'
                              : 'linear-gradient(to right, #f59e0b, #d97706)',
                        }}
                      />
                    </div>
                    <span className="text-sm font-bold w-12 text-right">
                      {member.goalPct}%
                    </span>
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>
        </div>

        {/* Co-op Boss */}
        <div>
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="bg-forge-surface border border-forge-border rounded-2xl p-6"
          >
            <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider mb-4 flex items-center gap-2">
              <Swords size={14} /> Co-op Boss
            </h2>
            <div className="text-center mb-4">
              <span className="text-5xl">🐲</span>
              <h3 className="text-lg font-bold mt-2">{coopBossName}</h3>
              <p className="text-xs text-forge-text-muted">
                Squad must focus {coopBossMax} min combined this week
              </p>
            </div>

            <div className="mb-4">
              <div className="flex justify-between text-xs mb-1">
                <span className="text-forge-text-muted">{coopBossProgress} / {coopBossMax} min</span>
                <span className="text-forge-accent-light font-medium">
                  {Math.round((coopBossProgress / coopBossMax) * 100)}%
                </span>
              </div>
              <div className="h-4 bg-forge-bg rounded-full overflow-hidden">
                <motion.div
                  className="h-full rounded-full bg-gradient-to-r from-forge-accent to-purple-500"
                  initial={{ width: 0 }}
                  animate={{ width: `${(coopBossProgress / coopBossMax) * 100}%` }}
                  transition={{ duration: 1.5, ease: 'easeOut' }}
                />
              </div>
            </div>

            <div className="text-xs text-forge-text-muted text-center">
              <Target size={12} className="inline mr-1" />
              {coopBossMax - coopBossProgress} minutes remaining
            </div>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
