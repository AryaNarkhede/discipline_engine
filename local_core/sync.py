"""Background Cloud Sync client bridging Track B Local Core -> Track C API Gateway."""

from dataclasses import dataclass
import logging
import threading
import httpx

from local_core.storage import LocalCoreStorage


logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class SyncResult:
    """Outcome of a single sync cycle with Track C."""

    ok: bool
    pushed: int
    accepted: int
    duplicates_skipped: int
    error: str | None = None


class CloudSyncClient:
    """Batch-syncs buffered local telemetry to Track C (/api/v1/telemetry/ingest)."""

    def __init__(
        self,
        storage: LocalCoreStorage,
        *,
        cloud_api_url: str = "http://127.0.0.1:8000",
        access_token: str | None = None,
        username: str | None = None,
        password: str | None = None,
        http_client: httpx.Client | None = None,
    ) -> None:
        self.storage = storage
        self.cloud_api_url = cloud_api_url.rstrip("/")
        self.username = username
        self.password = password
        self._owns_client = http_client is None
        self._client = http_client or httpx.Client(base_url=self.cloud_api_url, timeout=5.0)
        if access_token:
            self.storage.set_cloud_credentials(token=access_token, username=username)

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def authenticate(self, username_or_email: str, password: str) -> str:
        """Log in against Track C /api/v1/auth/login and cache the bearer token."""
        res = self._client.post(
            "/api/v1/auth/login",
            json={"username_or_email": username_or_email, "password": password},
        )
        res.raise_for_status()
        data = res.json()
        token = data["access_token"]
        self.username = username_or_email
        self.password = password
        self.storage.set_cloud_credentials(token=token, username=username_or_email)
        return token

    def _ensure_token(self) -> str | None:
        token = self.storage.get_cloud_token()
        if token:
            return token
        if self.username and self.password:
            try:
                return self.authenticate(self.username, self.password)
            except Exception as exc:
                logger.warning("Auto-login to Track C failed: %s", exc)
                return None
        return None

    def sync_once(self, batch_limit: int = 200) -> SyncResult:
        """Push pending unsynced events to Track C and refresh Vault/Break state."""
        token = self._ensure_token()
        if not token:
            return SyncResult(
                ok=False,
                pushed=0,
                accepted=0,
                duplicates_skipped=0,
                error="Not authenticated with Track C",
            )

        pending = self.storage.get_unsynced_events(limit=batch_limit)
        headers = {"Authorization": f"Bearer {token}"}

        if not pending:
            self._pull_live_vault(headers)
            return SyncResult(ok=True, pushed=0, accepted=0, duplicates_skipped=0)

        payload = {
            "events": [
                {
                    "event_id": ev.event_id,
                    "timestamp": ev.timestamp,
                    "source": ev.source,
                    "app_name": ev.app_name,
                    "domain": ev.domain,
                    "category": ev.cloud_category,
                    "duration_sec": ev.duration_sec,
                    "idle_sec": ev.idle_sec,
                    "input_cadence_score": ev.input_cadence_score,
                    "tab_switches": ev.tab_switches,
                    "intentional": ev.intentional,
                }
                for ev in pending
            ],
            "process_immediately": True,
        }
        event_ids = [ev.event_id for ev in pending]

        try:
            res = self._client.post("/api/v1/telemetry/ingest", json=payload, headers=headers)
            if res.status_code == 401 and self.username and self.password:
                token = self.authenticate(self.username, self.password)
                headers = {"Authorization": f"Bearer {token}"}
                res = self._client.post("/api/v1/telemetry/ingest", json=payload, headers=headers)

            res.raise_for_status()
            body = res.json()
            self.storage.mark_synced(event_ids)
            self._pull_live_vault(headers)
            return SyncResult(
                ok=True,
                pushed=len(event_ids),
                accepted=int(body.get("accepted", len(event_ids))),
                duplicates_skipped=int(body.get("duplicates_skipped", 0)),
            )
        except Exception as exc:
            err = str(exc)
            self.storage.mark_sync_failed(event_ids, err)
            return SyncResult(
                ok=False,
                pushed=0,
                accepted=0,
                duplicates_skipped=0,
                error=err,
            )

    def _pull_live_vault(self, headers: dict[str, str]) -> None:
        try:
            live_res = self._client.get("/api/v1/telemetry/live", headers=headers)
            if live_res.status_code == 200:
                profile = live_res.json().get("profile") or {}
                self.storage.sync_vault_from_cloud(
                    guilt_free_vault_mins=profile.get("guilt_free_vault_mins"),
                    break_active_until=profile.get("break_active_until"),
                )
        except Exception:
            pass

    def run_until_stopped(self, stop_event: threading.Event, interval_sec: int = 30) -> None:
        """Periodically sync buffered events to Track C until stop_event is set."""
        wait_sec = max(5, int(interval_sec))
        while not stop_event.is_set():
            try:
                self.sync_once()
            except Exception:
                logger.exception("Cloud sync cycle failed")
            stop_event.wait(wait_sec)
