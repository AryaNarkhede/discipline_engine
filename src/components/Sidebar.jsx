import { NavLink } from 'react-router-dom';
import {
  Flame,
  Swords,
  Brain,
  BarChart3,
  Users,
  Shield,
  RotateCcw,
  Zap,
  LogIn,
  LogOut,
  Radio,
} from 'lucide-react';
import { useStore } from '../lib/store';

const NAV_ITEMS = [
  { to: '/', icon: Flame, label: 'Today' },
  { to: '/quests', icon: Swords, label: 'Quests' },
  { to: '/coach', icon: Brain, label: 'Coach' },
  { to: '/insights', icon: BarChart3, label: 'Insights' },
  { to: '/squad', icon: Users, label: 'Squad' },
  { to: '/privacy', icon: Shield, label: 'Privacy' },
];

export default function Sidebar() {
  const { state, dispatch, actions } = useStore();

  const statusLabel = state.user
    ? 'Live API Sync'
    : state.localCoreOnline
      ? 'Local Core Active'
      : state.backendOnline
        ? 'API Ready (Sign In)'
        : 'Demo Mode';

  const statusDot = state.user
    ? 'bg-forge-success'
    : state.backendOnline || state.localCoreOnline
      ? 'bg-forge-warning'
      : 'bg-forge-text-muted';

  return (
    <aside className="fixed left-0 top-0 bottom-0 w-20 lg:w-64 bg-forge-surface border-r border-forge-border flex flex-col z-40">
      {/* Logo */}
      <div className="flex items-center gap-3 px-4 py-5 border-b border-forge-border">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-forge-accent to-purple-500 flex items-center justify-center text-white font-bold text-lg shrink-0">
          <Zap size={22} />
        </div>
        <div className="hidden lg:block min-w-0">
          <span className="block text-base font-bold bg-gradient-to-r from-forge-accent-light to-purple-400 bg-clip-text text-transparent truncate">
            Discipline Engine
          </span>
          <span className="flex items-center gap-1.5 text-[11px] text-forge-text-muted mt-0.5">
            <span className={`w-2 h-2 rounded-full ${statusDot}`} />
            {statusLabel}
          </span>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 py-4 space-y-1 px-3">
        {NAV_ITEMS.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200 group
               ${isActive
                ? 'bg-forge-accent/15 text-forge-accent-light'
                : 'text-forge-text-muted hover:text-forge-text hover:bg-forge-surface-2'
              }`
            }
          >
            <Icon size={20} className="shrink-0" />
            <span className="hidden lg:block text-sm font-medium">{label}</span>
          </NavLink>
        ))}
      </nav>

      {/* Account & Reset */}
      <div className="p-3 border-t border-forge-border space-y-1">
        {state.user ? (
          <div className="hidden lg:flex items-center justify-between px-3 py-2 rounded-xl bg-forge-surface-2/60 text-xs">
            <span className="truncate font-medium">
              {state.user.avatar} {state.user.username}
            </span>
            <button
              onClick={actions.logout}
              title="Sign Out"
              className="text-forge-text-muted hover:text-forge-danger cursor-pointer"
            >
              <LogOut size={14} />
            </button>
          </div>
        ) : (
          <button
            onClick={() => dispatch({ type: 'SET_AUTH_MODAL', payload: true })}
            className="flex items-center gap-2 w-full px-3 py-2 rounded-xl text-forge-accent-light hover:bg-forge-accent/10 transition-all text-sm cursor-pointer"
          >
            {state.backendOnline ? <LogIn size={16} /> : <Radio size={16} />}
            <span className="hidden lg:block">
              {state.backendOnline ? 'Connect Account' : 'API Status'}
            </span>
          </button>
        )}

        <button
          onClick={() => {
            localStorage.removeItem('discipline_engine_state');
            localStorage.removeItem('focusforge_state');
            dispatch({ type: 'RESET_DEMO' });
          }}
          className="flex items-center gap-2 w-full px-3 py-2 rounded-xl text-forge-text-muted hover:text-forge-danger hover:bg-forge-danger/10 transition-all text-sm cursor-pointer"
        >
          <RotateCcw size={16} />
          <span className="hidden lg:block">Reset Demo</span>
        </button>
      </div>
    </aside>
  );
}
