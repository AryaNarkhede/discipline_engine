import { createContext, useContext, useReducer, useEffect, useCallback, useRef } from 'react';
import { generateMockData, generateQuests, APPS, SQUAD_MEMBERS } from './mockData';
import { calcXP, focusMultiplier, levelFromTotalXP } from './gamification';
import {
  activateVaultBreak,
  checkBackendHealth,
  createBossFight,
  fetchCoachInsights,
  fetchDashboardSummary,
  fetchLiveHud,
  fetchMe,
  fetchSquadLeaderboard,
  getAuthToken,
  ingestTelemetryBatch,
  loginUser,
  notifyLocalCoreBreak,
  probeLocalCore,
  registerUser,
  setAuthToken,
  syncLocalCoreRules,
} from './api';

const STORAGE_KEY = 'discipline_engine_state';

const CATEGORY_ICONS = {
  'Deep work': '💻',
  Communication: '💬',
  Learning: '📚',
  Distraction: '📱',
  Uncategorized: '🧩',
};

function mapSessionsToBlocksByDate(sessions = []) {
  const byDate = {};
  sessions.forEach((s) => {
    const dt = new Date(s.start_time);
    const isoDate = Number.isNaN(dt.getTime()) ? null : dt.toISOString().split('T')[0];
    if (!isoDate) return;
    if (!byDate[isoDate]) byDate[isoDate] = [];
    byDate[isoDate].push({
      app: s.is_fake_work ? `${s.primary_category} (Idle/Fake Work)` : s.primary_category,
      icon: CATEGORY_ICONS[s.primary_category] || '🧩',
      category: s.primary_category === 'Uncategorized' ? 'Communication' : s.primary_category,
      startHour: dt.getHours(),
      startMinute: dt.getMinutes(),
      duration: Math.max(1, Math.round(s.active_mins || 1)),
      focusScore: s.focus_score,
      isFakeWork: Boolean(s.is_fake_work),
    });
  });
  return byDate;
}

function mapBackendQuest(q) {
  return {
    id: q.id,
    title: q.title,
    description: q.description,
    difficulty: q.difficulty,
    progress: q.progress_pct ?? 0,
    completed: q.status === 'completed',
    xpReward: q.xp_reward ?? 0,
    sparksReward: q.sparks_reward ?? 0,
    targetMins: q.target_mins ?? 0,
    progressMins: q.progress_mins ?? 0,
  };
}

function mapBackendBoss(b) {
  if (!b) {
    return {
      name: 'Ship the Dashboard',
      maxHP: 120,
      currentHP: 75,
      defeated: false,
    };
  }
  return {
    id: b.id,
    name: b.title,
    maxHP: b.max_hp,
    currentHP: b.current_hp,
    defeated: b.status === 'completed' || b.current_hp <= 0,
    deadline: b.deadline,
  };
}

function getInitialState() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('focusforge_state');
    if (stored) {
      const parsed = JSON.parse(stored);
      const todayData = parsed.days?.[parsed.days.length - 1];
      if (!parsed.quests) {
        parsed.quests = generateQuests(todayData);
      }
      return {
        guiltFreeVaultMins: 15,
        breakActiveUntil: null,
        liveHud: null,
        coachInsights: [],
        squad: null,
        ...parsed,
        // Always reset transient/session-connection flags on reload
        backendOnline: false,
        localCoreOnline: false,
        user: null,
        authModalOpen: false,
        coachLoading: false,
        rewardModal: null,
        xpAnimations: [],
      };
    }
  } catch {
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
    currentApp: APPS[0],
    activityTimer: 0,
    simulationActive: false,
    focusSession: null,
    boss: {
      name: 'Ship the Dashboard',
      maxHP: 120,
      currentHP: 75,
      defeated: false,
    },
    guiltFreeVaultMins: 15,
    breakActiveUntil: null,
    liveHud: {
      focus_score: todayData?.focusScore ?? 78,
      flow_integrity: Math.max(35, 100 - Math.min(60, (todayData?.contextSwitches ?? 6) * 3)),
      is_fake_work: false,
      fatigue_flagged: false,
      fatigue_alert: null,
      recent_sessions: [],
    },
    coachInsights: [],
    squad: {
      members: SQUAD_MEMBERS.map((m) => ({
        username: m.name,
        avatar: m.avatar,
        role: m.role,
        goal_pct: m.goalPct,
        is_you: false,
      })),
      coop_boss_name: 'Sprint Dragon',
      coop_boss_progress_mins: 420,
      coop_boss_max_mins: 600,
    },
    backendOnline: false,
    localCoreOnline: false,
    user: null,
    authModalOpen: false,
    chatMessages: [
      {
        role: 'assistant',
        content:
          "Hey! I'm your Discipline Engine Focus Coach. Ask me anything about your focus patterns, Guilt-Free Vault, or Boss Fight—or try a suggested prompt below. 🎯",
      },
    ],
    coachLoading: false,
    privacy: {
      trackDeepWork: true,
      trackCommunication: true,
      trackLearning: true,
      trackDistraction: true,
      blocklist: ['facebook.com', 'tiktok.com', 'instagram.com', 'reddit.com'],
      paused: false,
    },
    xpAnimations: [],
    rewardModal: null,
  };
}

function reducer(state, action) {
  switch (action.type) {
    case 'RESET_DEMO':
      return {
        ...createFreshState(),
        backendOnline: state.backendOnline,
        localCoreOnline: state.localCoreOnline,
      };

    case 'SET_CONNECTION_STATUS':
      return {
        ...state,
        backendOnline: action.payload.backendOnline ?? state.backendOnline,
        localCoreOnline: action.payload.localCoreOnline ?? state.localCoreOnline,
      };

    case 'SET_USER':
      return { ...state, user: action.payload };

    case 'SET_AUTH_MODAL':
      return { ...state, authModalOpen: action.payload };

    case 'HYDRATE_BACKEND': {
      const { summary, live, squad, insights } = action.payload;
      const blocksByDate = mapSessionsToBlocksByDate(live?.recent_sessions || []);
      const days =
        summary?.days?.length > 0
          ? summary.days.map((d) => ({
              ...d,
              dayOfWeek: new Date(`${d.date}T12:00:00`).getDay(),
              blocks: blocksByDate[d.date] || [],
            }))
          : state.days;

      return {
        ...state,
        totalXP: summary.totalXP,
        level: summary.level,
        xpInLevel: summary.xpInLevel,
        xpNeeded: summary.xpNeeded,
        streak: summary.streak,
        longestStreak: summary.longestStreak,
        sparks: summary.sparks,
        freezeTokens: summary.freezeTokens,
        guiltFreeVaultMins: summary.guiltFreeVaultMins ?? 0,
        breakActiveUntil: summary.breakActiveUntil ?? null,
        days,
        quests: {
          daily: (summary.quests?.daily || []).map(mapBackendQuest),
          weekly: summary.quests?.weekly
            ? mapBackendQuest(summary.quests.weekly)
            : state.quests.weekly,
        },
        boss: mapBackendBoss(summary.boss),
        liveHud: live || state.liveHud,
        squad: squad || state.squad,
        coachInsights: insights || state.coachInsights,
      };
    }

    case 'UPDATE_LIVE_HUD': {
      const blocksByDate = mapSessionsToBlocksByDate(action.payload?.recent_sessions || []);
      const updatedDays =
        Object.keys(blocksByDate).length > 0
          ? state.days.map((d) =>
              blocksByDate[d.date] ? { ...d, blocks: blocksByDate[d.date] } : d
            )
          : state.days;
      return {
        ...state,
        days: updatedDays,
        liveHud: action.payload,
        ...(action.payload?.profile
          ? {
              totalXP: action.payload.profile.total_xp,
              level: action.payload.profile.level,
              xpInLevel: action.payload.profile.xp_in_level,
              xpNeeded: action.payload.profile.xp_needed,
              streak: action.payload.profile.current_streak,
              sparks: action.payload.profile.sparks,
              guiltFreeVaultMins: action.payload.profile.guilt_free_vault_mins,
              breakActiveUntil: action.payload.profile.break_active_until,
            }
          : {}),
        ...(action.payload?.active_boss ? { boss: mapBackendBoss(action.payload.active_boss) } : {}),
      };
    }

    case 'UPDATE_LOCAL_CORE_LIVE': {
      const lc = action.payload;
      if (!lc) return state;
      return {
        ...state,
        localCoreOnline: true,
        currentApp: lc.current_app
          ? {
              name: lc.current_app,
              category: lc.category || state.currentApp.category,
              icon: lc.icon || '💻',
            }
          : state.currentApp,
        liveHud: {
          ...(state.liveHud || {}),
          focus_score: lc.focus_score ?? state.liveHud?.focus_score ?? 0,
          flow_integrity: lc.flow_integrity ?? state.liveHud?.flow_integrity ?? 100,
          is_fake_work: lc.is_fake_work ?? state.liveHud?.is_fake_work ?? false,
        },
      };
    }

    case 'SET_CURRENT_APP': {
      const nextApp = action.payload;
      const breakActive =
        Boolean(state.breakActiveUntil) && new Date(state.breakActiveUntil).getTime() > Date.now();
      const isDistraction = nextApp.category === 'Distraction';
      const prevSwitches = state.days[state.days.length - 1]?.contextSwitches ?? 0;
      const nextFlow = breakActive
        ? state.liveHud?.flow_integrity ?? 85
        : isDistraction
          ? Math.max(25, (state.liveHud?.flow_integrity ?? 85) - 8)
          : Math.min(100, (state.liveHud?.flow_integrity ?? 85) + 2);
      const fatigueFlagged = !breakActive && nextFlow < 45;
      return {
        ...state,
        currentApp: nextApp,
        liveHud: {
          ...(state.liveHud || {}),
          flow_integrity: nextFlow,
          fatigue_flagged: fatigueFlagged,
          fatigue_alert: fatigueFlagged
            ? 'Context-switching spiked. Cash in 10m from your Guilt-Free Vault before doomscrolling hits.'
            : null,
        },
        days: state.days.map((d, idx) =>
          idx === state.days.length - 1
            ? { ...d, contextSwitches: prevSwitches + 1 }
            : d
        ),
      };
    }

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
          duration: 25 * 60,
          remaining: 25 * 60,
          demoMode,
          elapsed: 0,
        },
      };
    }

    case 'TICK_FOCUS_SESSION': {
      if (!state.focusSession) return state;
      const decrement = state.focusSession.demoMode ? 60 : 1;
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
      const newBossHP = state.boss ? Math.max(0, state.boss.currentHP - sessionMinutes) : 0;

      const nowDt = new Date();
      const updatedDays = state.days.map((d, idx) => {
        if (idx !== state.days.length - 1) return d;
        const catMins = {
          ...(d.categoryMinutes || {}),
          'Deep work': (d.categoryMinutes?.['Deep work'] || 0) + sessionMinutes,
        };
        return {
          ...d,
          categoryMinutes: catMins,
          totalMinutes: (d.totalMinutes || 0) + sessionMinutes,
          focusMinutes: (d.focusMinutes || 0) + sessionMinutes,
          xpEarned: (d.xpEarned || 0) + xpEarned,
          blocks: [
            ...(d.blocks || []),
            {
              app: 'Focus Session',
              icon: '🎯',
              category: 'Deep work',
              startHour: nowDt.getHours(),
              startMinute: nowDt.getMinutes(),
              duration: sessionMinutes,
            },
          ],
        };
      });
      const updatedToday = updatedDays[updatedDays.length - 1];
      const nextQuests = state.user ? state.quests : generateQuests(updatedToday);

      return {
        ...state,
        focusSession: null,
        days: updatedDays,
        quests: nextQuests,
        totalXP: newTotalXP,
        ...newLevelInfo,
        sparks: state.sparks + Math.floor(xpEarned / 10),
        guiltFreeVaultMins: (state.guiltFreeVaultMins ?? 0) + 5,
        boss: state.boss
          ? {
              ...state.boss,
              currentHP: newBossHP,
              defeated: newBossHP <= 0,
            }
          : null,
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

    case 'SET_BOSS':
      return { ...state, boss: action.payload };

    case 'ACTIVATE_VAULT_BREAK':
      return {
        ...state,
        guiltFreeVaultMins: action.payload.remainingVaultMins,
        breakActiveUntil: action.payload.breakActiveUntil,
      };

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
          blocklist: state.privacy.blocklist.filter((i) => i !== action.payload),
        },
      };

    case 'ADD_XP_ANIMATION':
      return { ...state, xpAnimations: [...state.xpAnimations, action.payload] };

    case 'REMOVE_XP_ANIMATION':
      return {
        ...state,
        xpAnimations: state.xpAnimations.filter((a) => a.id !== action.payload),
      };

    default:
      return state;
  }
}

const StoreContext = createContext(null);

export function StoreProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, null, getInitialState);
  const stateRef = useRef(state);
  stateRef.current = state;

  const syncFromBackend = useCallback(async () => {
    if (!getAuthToken()) return false;
    try {
      const [summary, live, squad, insights] = await Promise.all([
        fetchDashboardSummary(),
        fetchLiveHud(),
        fetchSquadLeaderboard(),
        fetchCoachInsights(),
      ]);
      dispatch({
        type: 'HYDRATE_BACKEND',
        payload: { summary, live, squad, insights },
      });
      return true;
    } catch (err) {
      if (err.status === 401) {
        setAuthToken(null);
        dispatch({ type: 'SET_USER', payload: null });
      }
      return false;
    }
  }, []);

  // Initial backend + Local Core discovery
  useEffect(() => {
    let cancelled = false;
    async function init() {
      const [backendOnline, localLive] = await Promise.all([
        checkBackendHealth(),
        probeLocalCore(),
      ]);
      if (cancelled) return;
      dispatch({
        type: 'SET_CONNECTION_STATUS',
        payload: { backendOnline, localCoreOnline: Boolean(localLive) },
      });
      if (localLive) {
        dispatch({ type: 'UPDATE_LOCAL_CORE_LIVE', payload: localLive });
      }
      if (backendOnline && getAuthToken()) {
        try {
          const user = await fetchMe();
          if (!cancelled) {
            dispatch({ type: 'SET_USER', payload: user });
            await syncFromBackend();
          }
        } catch {
          setAuthToken(null);
        }
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [syncFromBackend]);

  // Poll live HUD from Track C & Track B every 10s when connected
  useEffect(() => {
    if (!state.backendOnline || !state.user) return;
    const interval = setInterval(async () => {
      try {
        const live = await fetchLiveHud();
        dispatch({ type: 'UPDATE_LIVE_HUD', payload: live });
      } catch {
        // ignore transient errors
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [state.backendOnline, state.user]);

  // Persist to localStorage (debounced, omitting transient/session flags)
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const {
          xpAnimations,
          rewardModal,
          coachLoading,
          authModalOpen,
          backendOnline,
          localCoreOnline,
          user,
          ...rest
        } = state;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(rest));
      } catch {
        // ignore
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [state]);

  // Sync privacy/blocklist rules to Track B Local Core (best-effort)
  useEffect(() => {
    if (!state.localCoreOnline) return;
    syncLocalCoreRules({
      blocklist: state.privacy.blocklist,
      paused: state.privacy.paused,
    });
  }, [state.localCoreOnline, state.privacy.blocklist, state.privacy.paused]);

  // Predictive Fatigue Web Notification on false -> true edge
  const prevFatigueRef = useRef(false);
  useEffect(() => {
    const flagged = Boolean(state.liveHud?.fatigue_flagged);
    if (
      flagged &&
      !prevFatigueRef.current &&
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      new Notification('Discipline Engine — Predictive Fatigue Nudge', {
        body:
          state.liveHud?.fatigue_alert ||
          'Focus velocity dropped. Cash in 10m from your Guilt-Free Vault before doomscrolling starts.',
      });
    }
    prevFatigueRef.current = flagged;
  }, [state.liveHud?.fatigue_flagged, state.liveHud?.fatigue_alert]);

  // Activity simulation (and optional Track C telemetry push)
  useEffect(() => {
    if (!state.simulationActive || state.privacy.paused) return;
    const interval = setInterval(async () => {
      if (stateRef.current.privacy.paused) return;
      const apps = APPS;
      const current = stateRef.current.currentApp;
      let next;
      do {
        next = apps[Math.floor(Math.random() * apps.length)];
      } while (next.name === current.name);
      dispatch({ type: 'SET_CURRENT_APP', payload: next });
      dispatch({ type: 'TICK_ACTIVITY_TIMER' });

      // If connected to Track C, push real sanitized telemetry every 3rd tick
      if (stateRef.current.backendOnline && stateRef.current.user && stateRef.current.activityTimer % 3 === 0) {
        try {
          await ingestTelemetryBatch([
            {
              source: 'os_agent',
              app_name: next.name,
              category: next.category,
              duration_sec: 120,
              idle_sec: 5,
              input_cadence_score: next.category === 'Distraction' ? 0.45 : 0.85,
              tab_switches: next.category === 'Distraction' ? 6 : 1,
              intentional: next.category === 'Deep work',
            },
          ]);
          const live = await fetchLiveHud();
          dispatch({ type: 'UPDATE_LIVE_HUD', payload: live });
        } catch {
          // ignore if offline
        }
      }
    }, 3000);
    return () => clearInterval(interval);
  }, [state.simulationActive]);

  // Focus session timer
  useEffect(() => {
    if (!state.focusSession) return;
    if (state.focusSession.remaining <= 0) {
      const finish = async () => {
        dispatch({ type: 'END_FOCUS_SESSION' });
        if (stateRef.current.backendOnline && stateRef.current.user) {
          try {
            await ingestTelemetryBatch([
              {
                source: 'os_agent',
                app_name: 'Focus Session',
                category: 'Deep work',
                duration_sec: 1500,
                idle_sec: 30,
                input_cadence_score: 0.92,
                tab_switches: 1,
                intentional: true,
              },
            ]);
            await syncFromBackend();
          } catch {
            // keep local reward modal
          }
        }
      };
      finish();
      return;
    }
    const interval = setInterval(() => {
      dispatch({ type: 'TICK_FOCUS_SESSION' });
    }, 1000);
    return () => clearInterval(interval);
  }, [state.focusSession?.remaining, !!state.focusSession, syncFromBackend]);

  const login = useCallback(
    async ({ usernameOrEmail, password }) => {
      const res = await loginUser({ usernameOrEmail, password });
      dispatch({ type: 'SET_USER', payload: res.user });
      dispatch({ type: 'SET_AUTH_MODAL', payload: false });
      await syncFromBackend();
      return res.user;
    },
    [syncFromBackend]
  );

  const register = useCallback(
    async (payload) => {
      const res = await registerUser(payload);
      dispatch({ type: 'SET_USER', payload: res.user });
      dispatch({ type: 'SET_AUTH_MODAL', payload: false });
      await syncFromBackend();
      return res.user;
    },
    [syncFromBackend]
  );

  const logout = useCallback(() => {
    setAuthToken(null);
    dispatch({ type: 'SET_USER', payload: null });
  }, []);

  const startVaultBreak = useCallback(async (minutes) => {
    if (stateRef.current.backendOnline && stateRef.current.user) {
      const res = await activateVaultBreak(minutes);
      dispatch({
        type: 'ACTIVATE_VAULT_BREAK',
        payload: {
          remainingVaultMins: res.remaining_vault_mins,
          breakActiveUntil: res.break_active_until,
        },
      });
      await notifyLocalCoreBreak(minutes, res.break_active_until);
      return res;
    }

    const available = stateRef.current.guiltFreeVaultMins ?? 0;
    if (available < minutes) {
      throw new Error(`Need ${minutes}m in your Guilt-Free Vault (${available}m available).`);
    }
    const until = new Date(Date.now() + minutes * 60 * 1000).toISOString();
    dispatch({
      type: 'ACTIVATE_VAULT_BREAK',
      payload: {
        remainingVaultMins: available - minutes,
        breakActiveUntil: until,
      },
    });
    await notifyLocalCoreBreak(minutes, until);
    return { break_active_until: until, remaining_vault_mins: available - minutes };
  }, []);

  const spawnBoss = useCallback(async ({ title, targetMins = 120, deadline = null }) => {
    if (stateRef.current.backendOnline && stateRef.current.user) {
      const boss = await createBossFight({ title, targetMins, deadline });
      dispatch({ type: 'SET_BOSS', payload: mapBackendBoss(boss) });
      return boss;
    }
    const localBoss = {
      name: title,
      maxHP: targetMins,
      currentHP: targetMins,
      defeated: false,
      deadline,
    };
    dispatch({ type: 'SET_BOSS', payload: localBoss });
    return localBoss;
  }, []);

  return (
    <StoreContext.Provider
      value={{
        state,
        dispatch,
        actions: {
          login,
          register,
          logout,
          syncFromBackend,
          startVaultBreak,
          spawnBoss,
        },
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be inside StoreProvider');
  return ctx;
}
