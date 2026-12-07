"""Local SQLite offline telemetry buffer, rule cache, and live metrics store."""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import json
import os
import sqlite3
import threading
from typing import Any

from local_core.classifier import (
    DEFAULT_DOMAIN_RULES,
    TelemetryCategory,
    get_app_display,
    normalize_category,
    to_cloud_category,
)
from local_core.metrics import (
    LiveMetricsSnapshot,
    TelemetrySlice,
    compute_window_focus_score,
    detect_fatigue_burnout,
    update_flow_integrity,
)
from local_core.privacy import normalize_domain, redact_domain_for_telemetry, sanitize_app_name


@dataclass(frozen=True)
class BufferedEvent:
    """Sanitized event stored in the local SQLite buffer."""

    event_id: str
    timestamp: str
    source: str
    app_name: str
    domain: str | None
    category: TelemetryCategory
    cloud_category: str
    duration_sec: int
    idle_sec: int
    input_cadence_score: float
    tab_switches: int
    intentional: bool
    synced: int


def _parse_iso_utc(raw: str) -> datetime:
    cleaned = raw.strip()
    if cleaned.endswith("Z"):
        cleaned = f"{cleaned[:-1]}+00:00"
    dt = datetime.fromisoformat(cleaned)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _to_epoch_ms(value: str | int | float | None) -> int | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        num = int(value)
        return num * 1000 if num < 10_000_000_000 else num
    dt = _parse_iso_utc(str(value))
    return int(dt.timestamp() * 1000)


class LocalCoreStorage:
    """Thread-safe SQLite store for offline telemetry buffering and local rule/mode caching."""

    def __init__(
        self,
        db_path: str = "local_core/local_core.db",
        *,
        privacy_strict_mode: bool = True,
        fake_work_idle_threshold_sec: int = 120,
    ) -> None:
        self.db_path = db_path
        self.privacy_strict_mode = privacy_strict_mode
        self.fake_work_idle_threshold_sec = fake_work_idle_threshold_sec
        self._lock = threading.RLock()

        if db_path != ":memory:":
            parent = os.path.dirname(db_path)
            if parent:
                os.makedirs(parent, exist_ok=True)

        self._conn = sqlite3.connect(db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def _init_schema(self) -> None:
        with self._lock:
            if self.db_path != ":memory:":
                self._conn.execute("PRAGMA journal_mode=WAL;")
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS telemetry_buffer (
                    event_id TEXT PRIMARY KEY,
                    timestamp TEXT NOT NULL,
                    source TEXT NOT NULL,
                    app_name TEXT NOT NULL,
                    domain TEXT,
                    category TEXT NOT NULL,
                    cloud_category TEXT NOT NULL,
                    duration_sec INTEGER NOT NULL,
                    idle_sec INTEGER NOT NULL DEFAULT 0,
                    input_cadence_score REAL NOT NULL DEFAULT 1.0,
                    tab_switches INTEGER NOT NULL DEFAULT 0,
                    intentional INTEGER NOT NULL DEFAULT 0,
                    synced INTEGER NOT NULL DEFAULT 0,
                    sync_attempts INTEGER NOT NULL DEFAULT 0,
                    last_error TEXT,
                    created_at TEXT NOT NULL
                );
                """
            )
            self._conn.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_buffer_synced_ts
                    ON telemetry_buffer (synced, timestamp ASC);
                """
            )
            self._conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_buffer_ts ON telemetry_buffer(timestamp)"
            )
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS kv_state (
                    key TEXT PRIMARY KEY,
                    value_json TEXT NOT NULL
                );
                """
            )
            self._conn.commit()
            self._ensure_defaults()

    def _get_kv(self, key: str, default: Any = None) -> Any:
        row = self._conn.execute("SELECT value_json FROM kv_state WHERE key = ?", (key,)).fetchone()
        if row is None:
            return default
        return json.loads(row["value_json"])

    def _set_kv(self, key: str, value: Any) -> None:
        self._conn.execute(
            """
            INSERT INTO kv_state (key, value_json) VALUES (?, ?)
            ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
            """,
            (key, json.dumps(value)),
        )

    def _ensure_defaults(self) -> None:
        today_str = datetime.now(timezone.utc).date().isoformat()
        defaults: dict[str, Any] = {
            "mode": "focus",
            "break_ends_at": None,
            "paused": False,
            "blocklist": ["facebook.com", "tiktok.com", "instagram.com", "reddit.com"],
            "rules": dict(DEFAULT_DOMAIN_RULES),
            "guilt_free_vault_mins": 0,
            "deep_work_sec_for_vault": 0,
            "xp_today": 0,
            "xp_date": today_str,
            "flow_integrity": 100,
            "current_app": "VS Code",
            "current_category": "Deep work",
            "current_icon": "💻",
            "last_event_category": None,
            "last_event_domain": None,
            "cloud_access_token": None,
            "cloud_username": None,
            "last_sync_at": None,
            "last_fatigue_alert": None,
            "fatigue_flagged": False,
        }
        for key, val in defaults.items():
            if self._conn.execute("SELECT 1 FROM kv_state WHERE key = ?", (key,)).fetchone() is None:
                self._set_kv(key, val)
        self._conn.commit()

    def _expire_break_if_needed(self) -> None:
        mode = self._get_kv("mode", "focus")
        break_ends_at = self._get_kv("break_ends_at", None)
        now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
        if mode == "break" and break_ends_at is not None and int(break_ends_at) <= now_ms:
            paused = bool(self._get_kv("paused", False))
            self._set_kv("mode", "paused" if paused else "focus")
            self._set_kv("break_ends_at", None)
            self._conn.commit()

    def enqueue_events(self, events: list[dict[str, Any]]) -> tuple[int, int]:
        """
        Redact, normalize, and persist incoming events to the SQLite buffer.
        Returns (accepted_count, duplicates_skipped).
        """
        if not events:
            return 0, 0

        now_dt = datetime.now(timezone.utc)
        now_iso = now_dt.isoformat()
        today_str = now_dt.date().isoformat()

        with self._lock:
            self._expire_break_if_needed()
            if self._get_kv("xp_date") != today_str:
                self._set_kv("xp_date", today_str)
                self._set_kv("xp_today", 0)
                self._set_kv("deep_work_sec_for_vault", 0)

            accepted = 0
            duplicates = 0

            for raw in events:
                event_id = str(raw["event_id"])
                exists = self._conn.execute(
                    "SELECT 1 FROM telemetry_buffer WHERE event_id = ?", (event_id,)
                ).fetchone()
                if exists is not None:
                    duplicates += 1
                    continue

                app_name = sanitize_app_name(raw.get("app_name", "unknown"))
                domain = redact_domain_for_telemetry(
                    raw.get("domain"),
                    privacy_strict_mode=self.privacy_strict_mode,
                )
                category = normalize_category(raw.get("category"))
                cloud_cat = to_cloud_category(category, app_name=app_name, domain=domain)

                duration_sec = max(1, min(3600, int(raw["duration_sec"])))
                idle_sec = max(0, min(duration_sec, int(raw.get("idle_sec", 0))))
                cadence = max(0.0, min(1.0, float(raw.get("input_cadence_score", 1.0))))
                tab_switches = max(0, min(500, int(raw.get("tab_switches", 0))))
                intentional = 1 if raw.get("intentional", False) else 0
                source = raw.get("source", "os_agent")
                if source not in ("browser_ext", "os_agent"):
                    source = "os_agent"

                ts_raw = raw.get("timestamp")
                ts_iso = _parse_iso_utc(ts_raw).isoformat() if ts_raw else now_iso

                self._conn.execute(
                    """
                    INSERT INTO telemetry_buffer (
                        event_id, timestamp, source, app_name, domain,
                        category, cloud_category, duration_sec, idle_sec,
                        input_cadence_score, tab_switches, intentional,
                        synced, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
                    """,
                    (
                        event_id,
                        ts_iso,
                        source,
                        app_name,
                        domain,
                        category,
                        cloud_cat,
                        duration_sec,
                        idle_sec,
                        cadence,
                        tab_switches,
                        intentional,
                        now_iso,
                    ),
                )
                accepted += 1
                self._update_live_projections_locked({
                    "app_name": app_name,
                    "domain": domain,
                    "category": category,
                    "cloud_category": cloud_cat,
                    "duration_sec": duration_sec,
                    "idle_sec": idle_sec,
                    "input_cadence_score": cadence,
                    "tab_switches": tab_switches,
                    "timestamp": ts_iso,
                })

            self._conn.commit()
            return accepted, duplicates

    def _update_live_projections_locked(self, evt: dict[str, Any]) -> None:
        prev_cat = self._get_kv("last_event_category")
        prev_domain = self._get_kv("last_event_domain")
        cur_cat: TelemetryCategory = evt["category"]
        cur_domain = evt["domain"] or evt["app_name"]
        switched = prev_domain is not None and cur_domain != prev_domain

        metrics = self._compute_live_metrics_locked()
        next_flow = update_flow_integrity(
            int(self._get_kv("flow_integrity", 100)),
            previous_category=prev_cat,
            current_category=cur_cat,
            switched_context=switched,
            elapsed_sec=evt["duration_sec"],
            is_fake_work=metrics.is_fake_work,
        )
        self._set_kv("flow_integrity", next_flow)
        self._set_kv("last_event_category", cur_cat)
        self._set_kv("last_event_domain", cur_domain)

        display_name, icon = get_app_display(evt["app_name"], evt["domain"])
        self._set_kv("current_app", display_name)
        self._set_kv("current_category", evt["cloud_category"])
        self._set_kv("current_icon", icon)
        self._set_kv("fatigue_flagged", metrics.fatigue_flagged)
        self._set_kv("last_fatigue_alert", metrics.fatigue_alert)

        if not metrics.is_fake_work and cur_cat == "deep_work":
            active_sec = max(0, evt["duration_sec"] - evt["idle_sec"])
            earned_xp = round((active_sec / 60.0) * 10.0 * (0.5 + metrics.focus_score / 200.0))
            self._set_kv("xp_today", int(self._get_kv("xp_today", 0)) + earned_xp)

            if metrics.focus_score >= 60:
                acc = int(self._get_kv("deep_work_sec_for_vault", 0)) + active_sec
                if acc >= 25 * 60:
                    blocks = acc // (25 * 60)
                    vault_mins = int(self._get_kv("guilt_free_vault_mins", 0)) + blocks * 5
                    self._set_kv("guilt_free_vault_mins", vault_mins)
                    acc = acc % (25 * 60)
                self._set_kv("deep_work_sec_for_vault", acc)

    def _load_slices_since_locked(self, since_dt: datetime) -> list[TelemetrySlice]:
        rows = self._conn.execute(
            """
            SELECT timestamp, category, duration_sec, idle_sec, input_cadence_score, tab_switches
            FROM telemetry_buffer
            WHERE timestamp >= ?
            ORDER BY timestamp ASC
            """,
            (since_dt.isoformat(),),
        ).fetchall()
        return [
            TelemetrySlice(
                timestamp=_parse_iso_utc(r["timestamp"]),
                category=normalize_category(r["category"]),
                duration_sec=int(r["duration_sec"]),
                idle_sec=int(r["idle_sec"]),
                input_cadence_score=float(r["input_cadence_score"]),
                tab_switches=int(r["tab_switches"]),
            )
            for r in rows
        ]

    def _compute_live_metrics_locked(self) -> LiveMetricsSnapshot:
        now = datetime.now(timezone.utc)
        slices_5m = self._load_slices_since_locked(now - timedelta(minutes=5))
        focus_score, is_fake = compute_window_focus_score(
            slices_5m, idle_threshold_sec=self.fake_work_idle_threshold_sec
        )
        today_start = datetime.combine(now.date(), datetime.min.time(), tzinfo=timezone.utc)
        today_slices = self._load_slices_since_locked(today_start)
        fatigue_flagged, fatigue_alert = detect_fatigue_burnout(
            today_slices, now=now, idle_threshold_sec=self.fake_work_idle_threshold_sec
        )
        return LiveMetricsSnapshot(
            focus_score=focus_score,
            flow_integrity=int(self._get_kv("flow_integrity", 100)),
            is_fake_work=is_fake,
            fatigue_flagged=fatigue_flagged,
            fatigue_alert=fatigue_alert,
        )

    def _today_activity_locked(self) -> dict[str, Any]:
        midnight = datetime.combine(datetime.now().date(), datetime.min.time())
        bounds = tuple(dt.astimezone(timezone.utc).isoformat() for dt in (midnight, midnight + timedelta(days=1)))
        rows = self._conn.execute(
            """SELECT cloud_category, duration_sec - idle_sec AS active_sec, tab_switches
               FROM telemetry_buffer WHERE timestamp >= ? AND timestamp < ? ORDER BY timestamp""",
            bounds,
        )
        seconds: dict[str, int] = {}
        blocks = []
        switches = 0
        for row in rows:
            category, active, count = row
            switches += count
            seconds[category] = seconds.get(category, 0) + active
            if active:
                if blocks and blocks[-1]["category"] == category:
                    blocks[-1]["seconds"] += active
                else:
                    blocks.append({"category": category, "seconds": active})
        return {"category_seconds": seconds, "blocks": blocks, "context_switches": switches}

    def get_live_stats(self, *, include_today: bool = False) -> dict[str, Any]:
        """Return live HUD metrics compatible with both Track A and Track D."""
        with self._lock:
            self._expire_break_if_needed()
            metrics = self._compute_live_metrics_locked()
            pending_count = self._conn.execute(
                "SELECT COUNT(*) FROM telemetry_buffer WHERE synced = 0"
            ).fetchone()[0]
            synced_count = self._conn.execute(
                "SELECT COUNT(*) FROM telemetry_buffer WHERE synced = 1"
            ).fetchone()[0]
            return {
                **({"today": self._today_activity_locked()} if include_today else {}),
                "last_event_at": self._conn.execute("SELECT MAX(timestamp) FROM telemetry_buffer").fetchone()[0],
                "focus_score": metrics.focus_score,
                "flow_integrity": metrics.flow_integrity,
                "guilt_free_vault_mins": int(self._get_kv("guilt_free_vault_mins", 0)),
                "mode": self._get_kv("mode", "focus"),
                "break_ends_at": self._get_kv("break_ends_at", None),
                "xp_today": int(self._get_kv("xp_today", 0)),
                "current_app": self._get_kv("current_app", "VS Code"),
                "category": self._get_kv("current_category", "Deep work"),
                "icon": self._get_kv("current_icon", "💻"),
                "is_fake_work": metrics.is_fake_work,
                "fatigue_flagged": metrics.fatigue_flagged,
                "fatigue_alert": metrics.fatigue_alert,
                "pending_sync_count": int(pending_count),
                "synced_count": int(synced_count),
                "last_sync_at": self._get_kv("last_sync_at", None),
            }

    def get_rules_state(self) -> dict[str, Any]:
        """Return cached domain rules, blocklist, mode, and break expiry in epoch ms."""
        with self._lock:
            self._expire_break_if_needed()
            rules: dict[str, str] = dict(self._get_kv("rules", DEFAULT_DOMAIN_RULES))
            blocklist: list[str] = list(self._get_kv("blocklist", []))
            for item in blocklist:
                norm = normalize_domain(item)
                if norm:
                    rules[norm] = "distraction"
            return {
                "rules": rules,
                "mode": self._get_kv("mode", "focus"),
                "break_ends_at": self._get_kv("break_ends_at", None),
                "blocklist": blocklist,
                "paused": bool(self._get_kv("paused", False)),
            }

    def update_rules(
        self,
        *,
        blocklist: list[str] | None = None,
        paused: bool | None = None,
        rules: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        """Update cached privacy blocklist, paused state, and/or domain rules."""
        with self._lock:
            self._expire_break_if_needed()
            current_rules: dict[str, str] = dict(self._get_kv("rules", DEFAULT_DOMAIN_RULES))
            if rules:
                for dom, cat in rules.items():
                    norm = normalize_domain(dom)
                    if norm:
                        current_rules[norm] = normalize_category(cat)

            if blocklist is not None:
                cleaned_list = []
                for item in blocklist:
                    norm = normalize_domain(item)
                    if norm and norm not in cleaned_list:
                        cleaned_list.append(norm)
                        current_rules[norm] = "distraction"
                self._set_kv("blocklist", cleaned_list)

            self._set_kv("rules", current_rules)

            if paused is not None:
                self._set_kv("paused", bool(paused))
                cur_mode = self._get_kv("mode", "focus")
                if paused:
                    self._set_kv("mode", "paused")
                elif cur_mode == "paused":
                    break_ends = self._get_kv("break_ends_at", None)
                    now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
                    if break_ends and int(break_ends) > now_ms:
                        self._set_kv("mode", "break")
                    else:
                        self._set_kv("mode", "focus")

            self._conn.commit()
            return self.get_rules_state()

    def activate_break(
        self,
        minutes: int,
        break_active_until: str | int | float | None = None,
    ) -> dict[str, Any]:
        """Enter Guilt-Free Break Mode until break_active_until (or now + minutes)."""
        with self._lock:
            now = datetime.now(timezone.utc)
            if break_active_until is not None:
                ends_ms = _to_epoch_ms(break_active_until)
            else:
                ends_ms = int((now + timedelta(minutes=max(1, minutes))).timestamp() * 1000)

            self._set_kv("mode", "break")
            self._set_kv("break_ends_at", ends_ms)

            vault = int(self._get_kv("guilt_free_vault_mins", 0))
            if vault >= minutes:
                self._set_kv("guilt_free_vault_mins", vault - minutes)

            self._conn.commit()
            return {
                "mode": "break",
                "break_ends_at": ends_ms,
                "guilt_free_vault_mins": int(self._get_kv("guilt_free_vault_mins", 0)),
            }

    def get_unsynced_events(self, limit: int = 200) -> list[BufferedEvent]:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT event_id, timestamp, source, app_name, domain, category,
                       cloud_category, duration_sec, idle_sec, input_cadence_score,
                       tab_switches, intentional, synced
                FROM telemetry_buffer
                WHERE synced = 0
                ORDER BY timestamp ASC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
            return [
                BufferedEvent(
                    event_id=r["event_id"],
                    timestamp=r["timestamp"],
                    source=r["source"],
                    app_name=r["app_name"],
                    domain=r["domain"],
                    category=normalize_category(r["category"]),
                    cloud_category=r["cloud_category"],
                    duration_sec=int(r["duration_sec"]),
                    idle_sec=int(r["idle_sec"]),
                    input_cadence_score=float(r["input_cadence_score"]),
                    tab_switches=int(r["tab_switches"]),
                    intentional=bool(r["intentional"]),
                    synced=int(r["synced"]),
                )
                for r in rows
            ]

    def mark_synced(self, event_ids: list[str]) -> None:
        if not event_ids:
            return
        with self._lock:
            placeholders = ",".join("?" for _ in event_ids)
            self._conn.execute(
                f"UPDATE telemetry_buffer SET synced = 1, last_error = NULL WHERE event_id IN ({placeholders})",
                event_ids,
            )
            self._set_kv("last_sync_at", datetime.now(timezone.utc).isoformat())
            self._conn.commit()

    def mark_sync_failed(self, event_ids: list[str], error: str) -> None:
        if not event_ids:
            return
        with self._lock:
            placeholders = ",".join("?" for _ in event_ids)
            self._conn.execute(
                f"""
                UPDATE telemetry_buffer
                SET sync_attempts = sync_attempts + 1, last_error = ?
                WHERE event_id IN ({placeholders})
                """,
                [error[:300], *event_ids],
            )
            self._conn.commit()

    def set_cloud_credentials(self, *, token: str | None, username: str | None = None) -> None:
        with self._lock:
            self._set_kv("cloud_access_token", token)
            if username is not None:
                self._set_kv("cloud_username", username)
            self._conn.commit()

    def get_cloud_token(self) -> str | None:
        with self._lock:
            return self._get_kv("cloud_access_token", None)

    def sync_vault_from_cloud(
        self,
        *,
        guilt_free_vault_mins: int | None = None,
        break_active_until: str | None = None,
    ) -> None:
        with self._lock:
            if guilt_free_vault_mins is not None:
                self._set_kv("guilt_free_vault_mins", int(guilt_free_vault_mins))
            if break_active_until is not None:
                ends_ms = _to_epoch_ms(break_active_until)
                now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
                if ends_ms and ends_ms > now_ms:
                    self._set_kv("mode", "break")
                    self._set_kv("break_ends_at", ends_ms)
            self._conn.commit()
