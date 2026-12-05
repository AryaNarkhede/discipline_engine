"""Windows OS Agent: active foreground window + Win32 HID idle/cadence polling."""

from ctypes import Structure, WinDLL, byref, c_int, c_uint, c_void_p, create_unicode_buffer, sizeof
from ctypes import wintypes
from dataclasses import dataclass
from datetime import datetime, timezone
import logging
import subprocess
import sys
import threading
import time
from typing import Callable, Protocol
import uuid

from local_core.classifier import TelemetryCategory, classify_os_window
from local_core.privacy import sanitize_app_name
from local_core.storage import LocalCoreStorage


logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class ForegroundSnapshot:
    """Single OS polling sample (window title remains in-memory only)."""

    timestamp: datetime
    app_name: str
    window_title: str
    idle_sec: int
    last_input_tick: int


class WindowProbe(Protocol):
    """Protocol for active window & HID idle probing (injectable for testing)."""

    def poll(self) -> ForegroundSnapshot | None: ...


class _LASTINPUTINFO(Structure):
    _fields_ = [("cbSize", c_uint), ("dwTime", c_uint)]


class Win32WindowProbe:
    """Zero-dependency Win32 foreground window + GetLastInputInfo idle probe via ctypes."""

    _PROCESS_QUERY_LIMITED_INFORMATION = 0x1000

    def __init__(self) -> None:
        self._available = sys.platform == "win32"
        if self._available:
            self._user32 = WinDLL("user32", use_last_error=True)
            self._kernel32 = WinDLL("kernel32", use_last_error=True)

            self._user32.GetForegroundWindow.restype = wintypes.HWND
            self._user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, c_int]
            self._user32.GetWindowTextW.restype = c_int
            self._user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, wintypes.LPDWORD]
            self._user32.GetWindowThreadProcessId.restype = wintypes.DWORD
            self._user32.GetLastInputInfo.argtypes = [c_void_p]
            self._user32.GetLastInputInfo.restype = wintypes.BOOL

            self._kernel32.GetTickCount.restype = wintypes.DWORD
            self._kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
            self._kernel32.OpenProcess.restype = wintypes.HANDLE
            self._kernel32.QueryFullProcessImageNameW.argtypes = [
                wintypes.HANDLE,
                wintypes.DWORD,
                wintypes.LPWSTR,
                wintypes.LPDWORD,
            ]
            self._kernel32.QueryFullProcessImageNameW.restype = wintypes.BOOL
            self._kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
            self._kernel32.CloseHandle.restype = wintypes.BOOL

    def poll(self) -> ForegroundSnapshot | None:
        if not self._available:
            return None

        hwnd = self._user32.GetForegroundWindow()
        if not hwnd:
            return None

        title_buf = create_unicode_buffer(512)
        self._user32.GetWindowTextW(hwnd, title_buf, 512)
        window_title = title_buf.value or ""

        pid = c_uint(0)
        self._user32.GetWindowThreadProcessId(hwnd, byref(pid))
        app_name = self._get_process_name(pid.value)

        lii = _LASTINPUTINFO()
        lii.cbSize = sizeof(_LASTINPUTINFO)
        idle_sec = 0
        last_input_tick = 0
        if self._user32.GetLastInputInfo(byref(lii)):
            tick_now = int(self._kernel32.GetTickCount()) & 0xFFFFFFFF
            last_input_tick = int(lii.dwTime) & 0xFFFFFFFF
            elapsed_ms = (tick_now - last_input_tick) & 0xFFFFFFFF
            idle_sec = max(0, elapsed_ms // 1000)

        return ForegroundSnapshot(
            timestamp=datetime.now(timezone.utc),
            app_name=app_name,
            window_title=window_title,
            idle_sec=idle_sec,
            last_input_tick=last_input_tick,
        )

    def _get_process_name(self, pid: int) -> str:
        if not pid:
            return "unknown"
        handle = self._kernel32.OpenProcess(self._PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
        if not handle:
            return "unknown"
        try:
            buf = create_unicode_buffer(512)
            size = c_uint(512)
            if self._kernel32.QueryFullProcessImageNameW(handle, 0, buf, byref(size)):
                return sanitize_app_name(buf.value)
            return "unknown"
        finally:
            self._kernel32.CloseHandle(handle)


def send_windows_toast(title: str, message: str) -> None:
    """Best-effort desktop notification on Windows without third-party dependencies."""
    if sys.platform != "win32":
        return
    safe_title = title.replace("'", " ").replace('"', " ")
    safe_msg = message.replace("'", " ").replace('"', " ")
    ps_script = (
        "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null; "
        "$t = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent("
        "[Windows.UI.Notifications.ToastTemplateType]::ToastText02); "
        "$nodes = $t.GetElementsByTagName('text'); "
        f"$nodes.Item(0).AppendChild($t.CreateTextNode('{safe_title}')) > $null; "
        f"$nodes.Item(1).AppendChild($t.CreateTextNode('{safe_msg}')) > $null; "
        "$toast = [Windows.UI.Notifications.ToastNotification]::new($t); "
        "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('DisciplineEngine').Show($toast);"
    )
    try:
        subprocess.Popen(
            ["powershell", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", ps_script],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except OSError:
        logger.debug("Toast notification skipped: PowerShell unavailable")


class OSActivityAgent:
    """
    Polls active foreground window + OS HID idle time every 1-2s, computes input cadence
    without logging keystrokes, redacts titles in-memory, and flushes events to SQLite.
    """

    def __init__(
        self,
        storage: LocalCoreStorage,
        probe: WindowProbe | None = None,
        *,
        poll_interval_sec: float = 2.0,
        flush_interval_sec: int = 15,
        on_fatigue_alert: Callable[[str], None] | None = None,
    ) -> None:
        self.storage = storage
        self.probe: WindowProbe = probe or Win32WindowProbe()
        self.poll_interval_sec = max(0.5, float(poll_interval_sec))
        self.flush_interval_sec = max(2, int(flush_interval_sec))
        self.on_fatigue_alert = on_fatigue_alert

        self._window_started_at: datetime | None = None
        self._last_poll_at: datetime | None = None
        self._current_app: str = ""
        self._current_category: TelemetryCategory = "uncategorized"
        self._current_domain: str | None = None
        self._total_polls: int = 0
        self._active_polls: int = 0
        self._accumulated_idle_sec: float = 0.0
        self._switches_in_window: int = 0
        self._last_input_tick: int | None = None
        self._last_fatigue_notified: bool = False

    def step(self, snapshot: ForegroundSnapshot | None = None) -> dict | None:
        """
        Process a single poll sample. Returns a flushed telemetry payload dict if a
        window boundary or flush interval elapsed, otherwise None.
        """
        rules_state = self.storage.get_rules_state()
        if rules_state.get("paused"):
            self._reset_window()
            return None

        sample = snapshot if snapshot is not None else self.probe.poll()
        if sample is None:
            return None

        app_name = sanitize_app_name(sample.app_name)
        rules_map: dict[str, TelemetryCategory] = rules_state.get("rules", {})  # type: ignore[assignment]
        blocklist: list[str] = rules_state.get("blocklist", [])
        category, domain_hint = classify_os_window(
            app_name,
            sample.window_title,
            rules=rules_map,
            blocklist=blocklist,
        )

        # HID activity check: active if input tick advanced OR OS idle_sec < 5s
        tick_changed = (
            self._last_input_tick is not None
            and sample.last_input_tick != self._last_input_tick
        )
        is_active_poll = tick_changed or sample.idle_sec < 5
        self._last_input_tick = sample.last_input_tick

        flushed_event: dict | None = None
        context_changed = bool(self._current_app) and (
            app_name != self._current_app
            or domain_hint != self._current_domain
            or category != self._current_category
        )

        if context_changed:
            flushed_event = self.flush(end_time=sample.timestamp)
            self._switches_in_window += 1

        if not self._current_app or self._window_started_at is None:
            self._window_started_at = sample.timestamp
            self._last_poll_at = sample.timestamp
            self._current_app = app_name
            self._current_category = category
            self._current_domain = domain_hint

        step_sec = (
            max(0.0, (sample.timestamp - self._last_poll_at).total_seconds())
            if self._last_poll_at is not None
            else self.poll_interval_sec
        )
        self._last_poll_at = sample.timestamp
        self._total_polls += 1
        if is_active_poll:
            self._active_polls += 1
        else:
            self._accumulated_idle_sec += min(step_sec if step_sec > 0 else self.poll_interval_sec, float(sample.idle_sec))

        elapsed = (sample.timestamp - self._window_started_at).total_seconds()
        if elapsed >= self.flush_interval_sec:
            flushed_event = self.flush(end_time=sample.timestamp) or flushed_event

        return flushed_event

    def flush(self, *, end_time: datetime | None = None) -> dict | None:
        """Persist the currently accumulated window into LocalCoreStorage."""
        if not self._current_app or self._window_started_at is None:
            return None

        now = end_time or self._last_poll_at or datetime.now(timezone.utc)
        duration_sec = int(round((now - self._window_started_at).total_seconds()))
        if duration_sec < 2:
            self._reset_window()
            return None

        duration_sec = min(3600, duration_sec)
        idle_sec = min(duration_sec, int(round(self._accumulated_idle_sec)))
        cadence = round(self._active_polls / max(1, self._total_polls), 2)

        event = {
            "event_id": str(uuid.uuid4()),
            "timestamp": now.astimezone(timezone.utc).isoformat(),
            "source": "os_agent",
            "app_name": self._current_app,
            "domain": self._current_domain,
            "category": self._current_category,
            "duration_sec": duration_sec,
            "idle_sec": idle_sec,
            "input_cadence_score": cadence,
            "tab_switches": self._switches_in_window,
            "intentional": self._current_category == "deep_work" and cadence >= 0.5,
        }
        self.storage.enqueue_events([event])
        self._check_fatigue_edge()
        self._reset_window()
        return event

    def _check_fatigue_edge(self) -> None:
        live = self.storage.get_live_stats()
        flagged = bool(live.get("fatigue_flagged"))
        alert = live.get("fatigue_alert")
        if flagged and not self._last_fatigue_notified and alert:
            if self.on_fatigue_alert is not None:
                self.on_fatigue_alert(alert)
        self._last_fatigue_notified = flagged

    def _reset_window(self) -> None:
        self._window_started_at = None
        self._last_poll_at = None
        self._current_app = ""
        self._current_category = "uncategorized"
        self._current_domain = None
        self._total_polls = 0
        self._active_polls = 0
        self._accumulated_idle_sec = 0.0
        self._switches_in_window = 0

    def run_until_stopped(self, stop_event: threading.Event) -> None:
        """Run polling loop in a background thread until stop_event is set."""
        while not stop_event.is_set():
            try:
                self.step()
            except Exception:
                logger.exception("OS Agent polling step failed")
            stop_event.wait(self.poll_interval_sec)
        try:
            self.flush()
        except Exception:
            logger.exception("OS Agent final flush failed")
