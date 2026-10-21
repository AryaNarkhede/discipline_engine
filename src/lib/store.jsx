import { createContext, useContext, useReducer, useEffect, useCallback, useRef } from 'react';
import { generateMockData, generateQuests, APPS } from './mockData';
import { calcXP, focusMultiplier, levelFromTotalXP, xpToNext } from './gamification';

const STORAGE_KEY = 'discipline_engine_state';

// ── Initial state ────────────────────────────────────────────
function getInitialState() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('focusforge_state');
    if (stored) {
      const parsed = JSON.parse(stored);
      // Re-generate quests from stored day data
      const todayData = parsed.days?.[parsed.days.length - 1];
      parsed.quests = generateQuests(todayData);
      return parsed;
    }
  } catch (e) {
    // fall through
  }
  return createFreshState();
}

function createFreshState() {
  const mock = generateMockData();
  const todayData = mock.days[mock.days.length - 1];
  return {
    ...mock,
    quests: generateQuests(todayData),
    // Live activity state
    currentApp: APPS[0],
    activityTimer: 0,
    simulationActive: false,
    // Focus session
    focusSession: null, // { startedAt, duration, remaining, demoMode }
    // Boss fight
    boss: {
      name: 'Ship the Dashboard',
      maxHP: 120,
      currentHP: 75,
      defeated: false,
    },
    // Chat messages
    chatMessages: [
      { role: 'assistant', content: 'Hey! I\'m your focus coach. Ask me anything about your productivity patterns, or try one of the suggested prompts below. 🎯' },
    ],
    coachLoading: false,
    // Privacy settings
    privacy: {
      trackDeepWork: true,
      trackCommunication: true,
      trackLearning: true,
      trackDistraction: true,
      blocklist: ['facebook.com', 'tiktok.com', 'instagram.com'],
      paused: false,
    },
    // XP animation queue
    xpAnimations: [],
    // Reward modal
    rewardModal: null,
  };
}

// ── Reducer ──────────────────────────────────────────────────
function reducer(state, action) {
  switch (action.type) {
    case 'RESET_DEMO':
      return createFreshState();

    case 'SET_CURRENT_APP':
      return { ...state, currentApp: action.payload };

    case 'TICK_ACTIVITY_TIMER':
      return { ...state, activityTimer: state.activityTimer + 1 };

    case 'TOGGLE_SIMULATION':
      return { ...state, simulationActive: !state.simulationActive };

    case 'START_FOCUS_SESSION': {
      const demoMode = action.payload?.demoMode ?? true;
      return {
        ...state,
        focusSession: {
          startedAt: Date.now(),
          duration: 25 * 60, // 25 min in seconds
          remaining: 25 * 60,
          demoMode,
          elapsed: 0,
        },
      };
    }

    case 'TICK_FOCUS_SESSION': {
      if (!state.focusSession) return state;
      const decrement = state.focusSession.demoMode ? 60 : 1; // 60× speed in demo
      const remaining = Math.max(0, state.focusSession.remaining - decrement);
      const elapsed = state.focusSession.duration - remaining;
      return {
        ...state,
        focusSession: { ...state.focusSession, remaining, elapsed },
      };
    }

    case 'END_FOCUS_SESSION': {
      if (!state.focusSession) return state;
      const sessionMinutes = 25;
      const fm = focusMultiplier(sessionMinutes, 2);
      const xpEarned = calcXP({
        activeMinutes: sessionMinutes,
        focusMult: fm,
        category: 'Deep work',
        intentional: true,
        activeHoursToday: 2,
      });
      const newTotalXP = state.totalXP + xpEarned;
      const newLevelInfo = levelFromTotalXP(newTotalXP);
      const leveledUp = newLevelInfo.level > state.level;
      // Update boss
      const newBossHP = Math.max(0, state.boss.currentHP - sessionMinutes);
      return {
        ...state,
        focusSession: null,
        totalXP: newTotalXP,
        ...newLevelInfo,
        sparks: state.sparks + Math.floor(xpEarned / 10),
        boss: {
          ...state.boss,
          currentHP: newBossHP,
          defeated: newBossHP <= 0,
        },
        rewardModal: {
          xpEarned,
          multipliers: {
            focusMult: fm,
            categoryWeight: 1.0,
            intentBonus: 1.25,
            fatigueFactor: 1.0,
          },
          leveledUp,
          newLevel: newLevelInfo.level,
        },
      };
    }

    case 'DISMISS_REWARD':
      return { ...state, rewardModal: null };

    case 'ADD_CHAT_MESSAGE':
      return { ...state, chatMessages: [...state.chatMessages, action.payload] };

    case 'SET_COACH_LOADING':
      return { ...state, coachLoading: action.payload };

    case 'UPDATE_BOSS_NAME':
      return { ...state, boss: { ...state.boss, name: action.payload } };

    case 'TOGGLE_PRIVACY': {
      const key = action.payload;
      return {
        ...state,
        privacy: { ...state.privacy, [key]: !state.privacy[key] },
      };
    }

    case 'ADD_BLOCKLIST_ITEM':
      return {
        ...state,
        privacy: {
          ...state.privacy,
          blocklist: [...state.privacy.blocklist, action.payload],
        },
      };

    case 'REMOVE_BLOCKLIST_ITEM':
      return {
        ...state,
        privacy: {
          ...state.privacy,
          blocklist: state.privacy.blocklist.filter(i => i !== action.payload),
        },
      };

    case 'ADD_XP_ANIMATION':
      return {
        ...state,
        xpAnimations: [...state.xpAnimations, action.payload],
      };

    case 'REMOVE_XP_ANIMATION':
      return {
        ...state,
        xpAnimations: state.xpAnimations.filter(a => a.id !== action.payload),
      };

    default:
      return state;
  }
}

// ── Context ──────────────────────────────────────────────────
const StoreContext = createContext(null);

export function StoreProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, null, getInitialState);
  const stateRef = useRef(state);
  stateRef.current = state;

  // Persist to localStorage on every change (debounced)
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const { xpAnimations, rewardModal, coachLoading, ...rest } = state;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(rest));
      } catch (e) {
        // quota exceeded, ignore
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [state]);

  // Activity simulation
  useEffect(() => {
    if (!state.simulationActive) return;
    const interval = setInterval(() => {
      const apps = APPS;
      const current = stateRef.current.currentApp;
      let next;
      do {
        next = apps[Math.floor(Math.random() * apps.length)];
      } while (next.name === current.name);
      dispatch({ type: 'SET_CURRENT_APP', payload: next });
      dispatch({ type: 'TICK_ACTIVITY_TIMER' });
    }, 3000);
    return () => clearInterval(interval);
  }, [state.simulationActive]);

  // Focus session timer
  useEffect(() => {
    if (!state.focusSession) return;
    if (state.focusSession.remaining <= 0) {
      dispatch({ type: 'END_FOCUS_SESSION' });
      return;
    }
    const interval = setInterval(() => {
      dispatch({ type: 'TICK_FOCUS_SESSION' });
    }, 1000);
    return () => clearInterval(interval);
  }, [state.focusSession?.remaining, !!state.focusSession]);

  return (
    <StoreContext.Provider value={{ state, dispatch }}>
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be inside StoreProvider');
  return ctx;
}
