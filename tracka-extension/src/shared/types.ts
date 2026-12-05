export type TelemetryCategory =
  | 'deep_work'
  | 'shallow'
  | 'distraction'
  | 'uncategorized';

/**
 * Exact Raw Local Telemetry Event contract sent from Track A -> Local Core (127.0.0.1:47291).
 * Raw window titles and full URL paths are redacted locally before emission.
 */
export interface RawTelemetryEvent {
  event_id: string;
  timestamp: string;
  source: 'browser_ext';
  app_name: string;
  domain: string;
  category: TelemetryCategory;
  duration_sec: number;
  idle_sec: number;
  input_cadence_score: number;
  tab_switches: number;
}

export type ExtensionMode = 'focus' | 'break' | 'paused';

export type FrictionEscalationLevel = 1 | 2 | 3;

export interface YouTubeFilterConfig {
  allowEducational: boolean;
  blockShorts: boolean;
  blockHomeFeed: boolean;
  hideSidebarRecommendations: boolean;
  allowlistedChannels: string[];
  educationalKeywords: string[];
  distractionKeywords: string[];
}

export interface ExtensionSettings {
  localCoreUrl: string;
  telemetryFlushIntervalSec: number;
  fakeWorkIdleThresholdSec: number;
  escalationWindowMin: number;
  privacyStrictMode: boolean;
  customSensitiveDomains: string[];
  mode: ExtensionMode;
  breakEndsAt: number | null;
  youtubeFilter: YouTubeFilterConfig;
  rules: Record<string, TelemetryCategory>;
}

export interface ActiveTimebox {
  domain: string;
  intent: string;
  durationSec: number;
  startedAt: number;
  expiresAt: number;
  level: FrictionEscalationLevel;
}

export interface ImpulseTracker {
  [domain: string]: number[];
}

export interface EngagementSnapshot {
  scrollEvents: number;
  scrollDistancePx: number;
  keyEvents: number;
  clickEvents: number;
  mouseMoveEvents: number;
  maxScrollDepthPct: number;
  lastActiveAt: number;
}

export interface YouTubeContext {
  url: string;
  pathname: string;
  title?: string;
  channelName?: string;
  descriptionSnippet?: string;
  categoryBadge?: string;
}

export interface YouTubeEvaluation {
  action: 'allow' | 'intercept' | 'neutral';
  category: TelemetryCategory;
  reason: string;
  isShorts: boolean;
  isHomeFeed: boolean;
  videoTitle?: string;
  channelName?: string;
}

export interface LocalStatsSnapshot {
  focusScore: number;
  flowIntegrity: number;
  deepWorkMinsToday: number;
  shallowMinsToday: number;
  distractedMinsToday: number;
  idleMinsToday: number;
  blockedAttemptsToday: number;
  overridesToday: number;
  xpEarnedToday: number;
  guiltFreeVaultMins: number;
  tabSwitchesPerMin: number;
  isFakeWorkDetected: boolean;
  localCoreConnected: boolean;
  lastSyncAt: number | null;
  activeDomain: string;
  activeCategory: TelemetryCategory;
  todayDate: string;
}

export interface GateCheckResponse {
  shouldIntercept: boolean;
  level: FrictionEscalationLevel;
  impulseCountInWindow: number;
  xpAtRisk: number;
  flowIntegrity: number;
  activeTimebox: ActiveTimebox | null;
  mode: ExtensionMode;
  reason: string;
}

export type RuntimeMessage =
  | {
      type: 'CHECK_GATE';
      domain: string;
      url: string;
      youtubeEvaluation?: YouTubeEvaluation;
    }
  | {
      type: 'RECORD_ENGAGEMENT';
      domain: string;
      snapshot: EngagementSnapshot;
      youtubeEvaluation?: YouTubeEvaluation;
    }
  | {
      type: 'GRANT_TIMEBOX';
      domain: string;
      intent: string;
      durationSec: number;
      level: FrictionEscalationLevel;
    }
  | {
      type: 'END_TIMEBOX';
      domain: string;
    }
  | {
      type: 'SET_MODE';
      mode: ExtensionMode;
      breakDurationMin?: number;
    }
  | {
      type: 'SET_DOMAIN_RULE';
      domain: string;
      category: TelemetryCategory;
    }
  | {
      type: 'GET_HUD_STATE';
    }
  | {
      type: 'FORCE_SYNC';
    }
  | {
      type: 'RECHECK_PAGE';
      tabId?: number;
    };
