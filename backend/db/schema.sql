-- Discipline Engine — Track C: PostgreSQL + TimescaleDB Event Store Schema
-- Run against PostgreSQL 15+ with TimescaleDB extension enabled.

CREATE EXTENSION IF NOT EXISTS timescaledb;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Users & Squad Identity
CREATE TABLE IF NOT EXISTS users (
    user_id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username        VARCHAR(64) UNIQUE NOT NULL,
    email           VARCHAR(255) UNIQUE NOT NULL,
    password_hash   TEXT NOT NULL,
    role            VARCHAR(32) NOT NULL DEFAULT 'Engineer',
    avatar          VARCHAR(16) NOT NULL DEFAULT '🧑',
    daily_goal_mins INTEGER NOT NULL DEFAULT 180,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Raw Local Telemetry Events (TimescaleDB Hypertable)
-- Stores sanitized metadata only; raw window titles and URL paths are stripped on-device.
CREATE TABLE IF NOT EXISTS telemetry_events (
    event_id            UUID NOT NULL,
    time                TIMESTAMPTZ NOT NULL,
    user_id             UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    source              VARCHAR(32) NOT NULL CHECK (source IN ('browser_ext', 'os_agent')),
    app_name            VARCHAR(128) NOT NULL,
    domain              VARCHAR(255),
    category            VARCHAR(32) NOT NULL CHECK (
                            category IN ('Deep work', 'Communication', 'Learning', 'Distraction', 'Uncategorized')
                        ),
    duration_sec        INTEGER NOT NULL CHECK (duration_sec > 0 AND duration_sec <= 3600),
    idle_sec            INTEGER NOT NULL DEFAULT 0 CHECK (idle_sec >= 0),
    input_cadence_score DOUBLE PRECISION NOT NULL DEFAULT 1.0 CHECK (input_cadence_score >= 0.0 AND input_cadence_score <= 1.0),
    tab_switches        INTEGER NOT NULL DEFAULT 0 CHECK (tab_switches >= 0),
    intentional         BOOLEAN NOT NULL DEFAULT FALSE,
    processed           BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (time, event_id)
);

SELECT create_hypertable('telemetry_events', 'time', if_not_exists => TRUE);

CREATE INDEX IF NOT EXISTS idx_telemetry_user_time
    ON telemetry_events (user_id, time DESC);

CREATE INDEX IF NOT EXISTS idx_telemetry_unprocessed
    ON telemetry_events (user_id, processed, time ASC)
    WHERE processed = FALSE;

-- 3. Sessionized Focus Windows (5-min / coherent focus blocks)
CREATE TABLE IF NOT EXISTS focus_sessions (
    session_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    start_time          TIMESTAMPTZ NOT NULL,
    end_time            TIMESTAMPTZ NOT NULL,
    primary_category    VARCHAR(32) NOT NULL,
    focus_score         INTEGER NOT NULL CHECK (focus_score >= 0 AND focus_score <= 100),
    deep_work_mins      DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    active_mins         DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    switch_count        INTEGER NOT NULL DEFAULT 0,
    is_fake_work        BOOLEAN NOT NULL DEFAULT FALSE,
    fatigue_flagged     BOOLEAN NOT NULL DEFAULT FALSE,
    xp_earned           INTEGER NOT NULL DEFAULT 0,
    vault_mins_earned   INTEGER NOT NULL DEFAULT 0,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_focus_sessions_user_start
    ON focus_sessions (user_id, start_time DESC);

-- 4. Gamification Profiles & Guilt-Free Time Vault
CREATE TABLE IF NOT EXISTS gamification_profiles (
    user_id                 UUID PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    total_xp                INTEGER NOT NULL DEFAULT 0,
    level                   INTEGER NOT NULL DEFAULT 1,
    xp_in_level             INTEGER NOT NULL DEFAULT 0,
    xp_needed               INTEGER NOT NULL DEFAULT 100,
    current_streak          INTEGER NOT NULL DEFAULT 0,
    longest_streak          INTEGER NOT NULL DEFAULT 0,
    sparks                  INTEGER NOT NULL DEFAULT 0,
    freeze_tokens           INTEGER NOT NULL DEFAULT 2,
    guilt_free_vault_mins   INTEGER NOT NULL DEFAULT 0,
    break_active_until      TIMESTAMPTZ,
    active_boss_id          UUID,
    last_active_date        DATE,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Quests & Deadline Boss Fights
CREATE TABLE IF NOT EXISTS quests_and_bosses (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    kind            VARCHAR(16) NOT NULL CHECK (kind IN ('daily_quest', 'weekly_quest', 'boss')),
    title           VARCHAR(160) NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    difficulty      VARCHAR(16) NOT NULL DEFAULT 'medium',
    target_mins     INTEGER NOT NULL DEFAULT 120,
    progress_mins   DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    current_hp      INTEGER NOT NULL DEFAULT 120,
    max_hp          INTEGER NOT NULL DEFAULT 120,
    xp_reward       INTEGER NOT NULL DEFAULT 100,
    sparks_reward   INTEGER NOT NULL DEFAULT 10,
    status          VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'defeated', 'expired')),
    deadline        TIMESTAMPTZ,
    quest_date      DATE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_quests_user_status
    ON quests_and_bosses (user_id, kind, status);

-- 6. LLM Coach Insights & Fatigue Nudges
CREATE TABLE IF NOT EXISTS coach_insights (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id                 UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    date                    DATE NOT NULL,
    fatigue_window          VARCHAR(64) NOT NULL DEFAULT 'None detected',
    summary_text            TEXT NOT NULL,
    experiment_suggestion   TEXT NOT NULL,
    avg_focus_score         INTEGER NOT NULL DEFAULT 0,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_coach_insights_user_date
    ON coach_insights (user_id, date DESC);
