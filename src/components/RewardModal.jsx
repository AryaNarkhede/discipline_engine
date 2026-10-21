import { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Trophy, Star, Sparkles, X } from 'lucide-react';
import confetti from 'canvas-confetti';
import { useStore } from '../lib/store';

export default function RewardModal() {
  const { state, dispatch } = useStore();
  const reward = state.rewardModal;

  useEffect(() => {
    if (reward?.leveledUp) {
      // Fire confetti
      const duration = 2000;
      const end = Date.now() + duration;
      const frame = () => {
        confetti({
          particleCount: 3,
          angle: 60 + Math.random() * 60,
          spread: 55,
          origin: { x: Math.random(), y: Math.random() * 0.6 },
          colors: ['#6366f1', '#818cf8', '#a78bfa', '#22c55e', '#f59e0b'],
        });
        if (Date.now() < end) requestAnimationFrame(frame);
      };
      frame();
    }
  }, [reward?.leveledUp]);

  if (!reward) return null;

  const { xpEarned, multipliers, leveledUp, newLevel } = reward;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[100]"
        onClick={() => dispatch({ type: 'DISMISS_REWARD' })}
      >
        <motion.div
          initial={{ scale: 0.8, opacity: 0, y: 20 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.8, opacity: 0, y: 20 }}
          transition={{ type: 'spring', damping: 20 }}
          className="bg-forge-surface border border-forge-border rounded-2xl p-8 max-w-md w-full mx-4 relative overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Glow background */}
          <div className="absolute inset-0 bg-gradient-to-br from-forge-accent/10 to-purple-500/10 pointer-events-none" />

          {/* Close button */}
          <button
            onClick={() => dispatch({ type: 'DISMISS_REWARD' })}
            className="absolute top-4 right-4 text-forge-text-muted hover:text-forge-text transition cursor-pointer"
          >
            <X size={20} />
          </button>

          <div className="relative z-10 text-center">
            {/* Icon */}
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ type: 'spring', delay: 0.1 }}
              className="w-20 h-20 mx-auto mb-4 rounded-2xl bg-gradient-to-br from-forge-accent to-purple-500 flex items-center justify-center"
            >
              {leveledUp ? <Trophy size={36} className="text-yellow-300" /> : <Star size={36} className="text-white" />}
            </motion.div>

            {/* Title */}
            <h2 className="text-2xl font-bold mb-1">
              {leveledUp ? '🎉 Level Up!' : '✨ Focus Complete!'}
            </h2>
            {leveledUp && (
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.3 }}
                className="text-forge-accent-light text-lg font-semibold"
              >
                Level {newLevel} reached!
              </motion.p>
            )}

            {/* XP earned */}
            <motion.div
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.2 }}
              className="mt-6 mb-6"
            >
              <span className="text-5xl font-extrabold bg-gradient-to-r from-forge-accent-light to-forge-success bg-clip-text text-transparent">
                +{xpEarned} XP
              </span>
            </motion.div>

            {/* Multiplier breakdown */}
            <div className="bg-forge-bg/50 rounded-xl p-4 mb-6 text-left space-y-2">
              <p className="text-xs uppercase tracking-wider text-forge-text-muted font-semibold mb-3">Multiplier Breakdown</p>
              {[
                { label: 'Focus Quality', value: `×${multipliers.focusMult.toFixed(1)}`, icon: '🎯' },
                { label: 'Category (Deep Work)', value: `×${multipliers.categoryWeight.toFixed(1)}`, icon: '💻' },
                { label: 'Intent Bonus', value: `×${multipliers.intentBonus.toFixed(2)}`, icon: '⚡' },
                { label: 'Fatigue Factor', value: `×${multipliers.fatigueFactor.toFixed(1)}`, icon: '🔋' },
              ].map((m, i) => (
                <motion.div
                  key={m.label}
                  initial={{ x: -20, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  transition={{ delay: 0.3 + i * 0.1 }}
                  className="flex items-center justify-between text-sm"
                >
                  <span className="text-forge-text-muted">
                    {m.icon} {m.label}
                  </span>
                  <span className="font-semibold text-forge-accent-light">{m.value}</span>
                </motion.div>
              ))}
            </div>

            {/* Continue button */}
            <button
              onClick={() => dispatch({ type: 'DISMISS_REWARD' })}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-forge-accent to-purple-500 text-white font-semibold hover:opacity-90 transition cursor-pointer"
            >
              <Sparkles size={16} className="inline mr-2" />
              Continue Forging
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
