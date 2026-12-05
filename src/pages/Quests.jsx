import { useState } from 'react';
import { motion } from 'framer-motion';
import { Swords, Trophy, Star, Flame, Zap, Crown, Shield } from 'lucide-react';
import { useStore } from '../lib/store';

const DIFFICULTY_COLORS = {
  easy: { bg: 'bg-forge-success/10', text: 'text-forge-success', border: 'border-forge-success/20' },
  medium: { bg: 'bg-forge-warning/10', text: 'text-forge-warning', border: 'border-forge-warning/20' },
  stretch: { bg: 'bg-forge-danger/10', text: 'text-forge-danger', border: 'border-forge-danger/20' },
};

function QuestCard({ quest, index }) {
  const colors = DIFFICULTY_COLORS[quest.difficulty] || DIFFICULTY_COLORS.medium;

  return (
    <motion.div
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: index * 0.1 }}
      className={`bg-forge-surface border border-forge-border rounded-2xl p-5 relative overflow-hidden
        ${quest.completed ? 'ring-1 ring-forge-success/30' : ''}`}
    >
      {quest.completed && (
        <div className="absolute top-0 right-0 w-20 h-20">
          <div className="absolute top-3 right-[-22px] w-[100px] text-center bg-forge-success text-white text-[10px] font-bold py-0.5 rotate-45">
            DONE
          </div>
        </div>
      )}

      <div className="flex items-start justify-between mb-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wider ${colors.bg} ${colors.text}`}>
              {quest.difficulty}
            </span>
            <h3 className="text-base font-semibold">{quest.title}</h3>
          </div>
          <p className="text-sm text-forge-text-muted">{quest.description}</p>
        </div>
      </div>

      {/* Progress bar */}
      <div className="mt-3">
        <div className="flex justify-between text-xs text-forge-text-muted mb-1">
          <span>Progress</span>
          <span>{Math.round(quest.progress)}%</span>
        </div>
        <div className="h-2 bg-forge-bg rounded-full overflow-hidden">
          <motion.div
            className="h-full rounded-full"
            initial={{ width: 0 }}
            animate={{ width: `${quest.progress}%` }}
            transition={{ duration: 1, ease: 'easeOut', delay: 0.2 + index * 0.1 }}
            style={{
              background: quest.completed
                ? 'linear-gradient(to right, #22c55e, #16a34a)'
                : 'linear-gradient(to right, #6366f1, #a78bfa)',
            }}
          />
        </div>
      </div>

      {/* Rewards */}
      <div className="flex items-center gap-3 mt-3 text-xs text-forge-text-muted">
        <span className="flex items-center gap-1">
          <Zap size={12} className="text-yellow-400" /> {quest.xpReward} XP
        </span>
        <span className="flex items-center gap-1">
          ✨ {quest.sparksReward} Sparks
        </span>
      </div>
    </motion.div>
  );
}

export default function QuestsPage() {
  const { state, actions } = useStore();
  const { quests, boss } = state;
  const [bossNameInput, setBossNameInput] = useState('');
  const [bossTargetMins, setBossTargetMins] = useState(120);
  const [spawning, setSpawning] = useState(false);

  const bossHPPct = boss.maxHP > 0 ? ((boss.maxHP - boss.currentHP) / boss.maxHP) * 100 : 0;

  const handleSpawnBoss = async (e) => {
    e.preventDefault();
    if (!bossNameInput.trim() || spawning) return;
    setSpawning(true);
    try {
      await actions.spawnBoss({
        title: bossNameInput.trim(),
        targetMins: Number(bossTargetMins) || 120,
      });
      setBossNameInput('');
    } finally {
      setSpawning(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Daily Quests */}
      <section>
        <div className="flex items-center gap-2 mb-4">
          <Star size={20} className="text-forge-accent-light" />
          <h1 className="text-xl font-bold">Daily Quests</h1>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(quests?.daily || []).map((q, i) => (
            <QuestCard key={q.id} quest={q} index={i} />
          ))}
        </div>
      </section>

      {/* Weekly Quest */}
      {quests?.weekly && (
        <section>
          <div className="flex items-center gap-2 mb-4">
            <Crown size={20} className="text-forge-warning" />
            <h1 className="text-xl font-bold">Weekly Quest</h1>
          </div>
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-forge-surface border border-forge-border rounded-2xl p-6"
          >
            <div className="flex items-center gap-3 mb-3">
              <div className="w-12 h-12 rounded-xl bg-forge-warning/15 flex items-center justify-center">
                <Trophy size={24} className="text-forge-warning" />
              </div>
              <div>
                <h3 className="font-semibold text-lg">{quests.weekly.title}</h3>
                <p className="text-sm text-forge-text-muted">{quests.weekly.description}</p>
              </div>
            </div>
            <div className="mt-4">
              <div className="flex justify-between text-xs text-forge-text-muted mb-1">
                <span>Progress</span>
                <span>{quests.weekly.progress}%</span>
              </div>
              <div className="h-3 bg-forge-bg rounded-full overflow-hidden">
                <motion.div
                  className="h-full rounded-full bg-gradient-to-r from-forge-warning to-yellow-500"
                  initial={{ width: 0 }}
                  animate={{ width: `${quests.weekly.progress}%` }}
                  transition={{ duration: 1.2, ease: 'easeOut' }}
                />
              </div>
            </div>
            <div className="flex items-center gap-3 mt-3 text-sm text-forge-text-muted">
              <span className="flex items-center gap-1">
                <Zap size={14} className="text-yellow-400" /> {quests.weekly.xpReward} XP
              </span>
              <span className="flex items-center gap-1">
                ✨ {quests.weekly.sparksReward} Sparks
              </span>
            </div>
          </motion.div>
        </section>
      )}

      {/* Boss Fight */}
      <section>
        <div className="flex items-center gap-2 mb-4">
          <Swords size={20} className="text-forge-danger" />
          <h1 className="text-xl font-bold">Boss Fight</h1>
        </div>
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className={`bg-forge-surface border rounded-2xl p-6 relative overflow-hidden
            ${boss.defeated
              ? 'border-forge-success/30'
              : 'border-forge-danger/20'
            }`}
        >
          {/* Background glow */}
          <div className={`absolute inset-0 pointer-events-none ${boss.defeated ? 'bg-gradient-to-br from-forge-success/5 to-transparent' : 'bg-gradient-to-br from-forge-danger/5 to-transparent'}`} />

          <div className="relative z-10">
            {boss.defeated ? (
              <div className="text-center py-4">
                <motion.div
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ type: 'spring' }}
                  className="w-20 h-20 mx-auto mb-4 rounded-2xl bg-gradient-to-br from-yellow-400 to-yellow-600 flex items-center justify-center"
                >
                  <Shield size={36} className="text-white" />
                </motion.div>
                <h3 className="text-2xl font-bold text-forge-success mb-1">Boss Defeated! 🎉</h3>
                <p className="text-forge-text-muted">You conquered "{boss.name}"</p>
                <div className="mt-4 inline-flex items-center gap-2 px-4 py-2 bg-forge-success/15 text-forge-success rounded-xl text-sm font-medium mb-6">
                  <Shield size={14} /> Boss Slayer Badge Earned
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-4 mb-4">
                  <div className="w-14 h-14 rounded-xl bg-forge-danger/15 flex items-center justify-center text-3xl">
                    🐉
                  </div>
                  <div className="flex-1">
                    <h3 className="font-semibold text-lg">{boss.name}</h3>
                    <p className="text-sm text-forge-text-muted">
                      Focus on your task to deplete the boss HP
                    </p>
                  </div>
                </div>

                {/* HP Bar */}
                <div className="mb-4">
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-forge-danger font-medium">
                      HP: {boss.currentHP} / {boss.maxHP}
                    </span>
                    <span className="text-forge-text-muted">
                      {Math.round(bossHPPct)}% depleted
                    </span>
                  </div>
                  <div className="h-4 bg-forge-bg rounded-full overflow-hidden">
                    <motion.div
                      className="h-full rounded-full bg-gradient-to-r from-forge-danger to-red-400"
                      initial={{ width: '100%' }}
                      animate={{ width: `${100 - bossHPPct}%` }}
                      transition={{ duration: 1, ease: 'easeOut' }}
                    />
                  </div>
                </div>
              </>
            )}

            {/* Spawn new Deadline Boss (always available) */}
            <form onSubmit={handleSpawnBoss} className="flex flex-wrap gap-2">
              <input
                type="text"
                value={bossNameInput}
                onChange={(e) => setBossNameInput(e.target.value)}
                placeholder="New deadline boss (e.g. OS Lab Submission)…"
                className="flex-1 min-w-[200px] bg-forge-bg border border-forge-border rounded-xl px-4 py-2 text-sm text-forge-text placeholder:text-forge-text-muted/50 focus:outline-none focus:border-forge-accent"
              />
              <input
                type="number"
                min={25}
                max={1200}
                step={25}
                value={bossTargetMins}
                onChange={(e) => setBossTargetMins(e.target.value)}
                title="Target deep-work minutes (Boss HP)"
                className="w-24 bg-forge-bg border border-forge-border rounded-xl px-3 py-2 text-sm text-forge-text focus:outline-none focus:border-forge-accent"
              />
              <button
                type="submit"
                disabled={!bossNameInput.trim() || spawning}
                className="px-4 py-2 rounded-xl bg-forge-danger/15 text-forge-danger text-sm font-medium hover:bg-forge-danger/25 transition cursor-pointer disabled:opacity-40"
              >
                {spawning ? 'Spawning…' : 'Spawn Boss'}
              </button>
            </form>
          </div>
        </motion.div>
      </section>
    </div>
  );
}
