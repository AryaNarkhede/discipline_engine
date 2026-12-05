import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, LogIn, UserPlus, Sparkles } from 'lucide-react';
import { useStore } from '../lib/store';

export default function AuthModal() {
  const { state, dispatch, actions } = useStore();
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  if (!state.authModalOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'login') {
        await actions.login({ usernameOrEmail: username, password });
      } else {
        await actions.register({ username, email, password });
      }
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoUser = async () => {
    setError('');
    setLoading(true);
    try {
      try {
        await actions.login({ usernameOrEmail: 'demo_student', password: 'password123' });
      } catch {
        await actions.register({
          username: 'demo_student',
          email: 'demo@discipline.local',
          password: 'password123',
          role: 'Student',
        });
      }
    } catch (err) {
      setError(err.message || 'Could not reach Track C backend on port 8000');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      >
        <motion.div
          initial={{ scale: 0.94, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="bg-forge-surface border border-forge-border rounded-2xl w-full max-w-md p-6 relative"
        >
          <button
            onClick={() => dispatch({ type: 'SET_AUTH_MODAL', payload: false })}
            className="absolute top-4 right-4 text-forge-text-muted hover:text-forge-text cursor-pointer"
          >
            <X size={18} />
          </button>

          <h2 className="text-lg font-bold mb-1">
            {mode === 'login' ? 'Connect to Track C Backend' : 'Create Discipline Engine Account'}
          </h2>
          <p className="text-xs text-forge-text-muted mb-4">
            {state.backendOnline
              ? 'FastAPI Gateway detected on port 8000. Sign in to sync real Focus Scores, Quests, and Vault.'
              : 'Backend not detected on port 8000. Start uvicorn or stay in offline Demo Mode.'}
          </p>

          <div className="flex gap-2 mb-4 bg-forge-bg p-1 rounded-xl">
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); }}
              className={`flex-1 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                mode === 'login' ? 'bg-forge-accent text-white' : 'text-forge-text-muted'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode('register'); setError(''); }}
              className={`flex-1 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                mode === 'register' ? 'bg-forge-accent text-white' : 'text-forge-text-muted'
              }`}
            >
              Register
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label className="block text-xs text-forge-text-muted mb-1">
                {mode === 'login' ? 'Username or Email' : 'Username'}
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. demo_student"
                className="w-full bg-forge-bg border border-forge-border rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-forge-accent"
              />
            </div>

            {mode === 'register' && (
              <div>
                <label className="block text-xs text-forge-text-muted mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@college.edu"
                  className="w-full bg-forge-bg border border-forge-border rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-forge-accent"
                />
              </div>
            )}

            <div>
              <label className="block text-xs text-forge-text-muted mb-1">Password</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="w-full bg-forge-bg border border-forge-border rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-forge-accent"
              />
            </div>

            {error && (
              <p className="text-xs text-forge-danger bg-forge-danger/10 border border-forge-danger/20 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading || !state.backendOnline}
              className="w-full py-2.5 rounded-xl bg-forge-accent text-white text-sm font-semibold hover:bg-forge-accent-light transition disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
            >
              {mode === 'login' ? <LogIn size={16} /> : <UserPlus size={16} />}
              {loading ? 'Connecting…' : mode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>

          {state.backendOnline && (
            <button
              type="button"
              onClick={handleDemoUser}
              disabled={loading}
              className="mt-3 w-full py-2 rounded-xl bg-forge-surface-2 border border-forge-border text-xs font-medium text-forge-accent-light hover:bg-forge-accent/10 transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Sparkles size={14} /> 1-Click Demo Account (demo_student)
            </button>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
