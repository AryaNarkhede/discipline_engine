"""Unified Track B launcher: Local Core HTTP server + OS Agent + Cloud Sync worker."""

import argparse
import logging
import threading

import uvicorn

from local_core.api import create_app
from local_core.config import get_local_settings
from local_core.os_agent import OSActivityAgent, send_windows_toast
from local_core.storage import LocalCoreStorage
from local_core.sync import CloudSyncClient


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("local_core.run")


def main() -> None:
    parser = argparse.ArgumentParser(description="Discipline Engine Track B (OS Agent + Local Core)")
    parser.add_argument("--host", default=None, help="Bind host (default 127.0.0.1)")
    parser.add_argument("--port", type=int, default=None, help="Bind port (default 47291)")
    parser.add_argument("--no-os-agent", action="store_true", help="Run Local Core HTTP + Sync without OS polling")
    parser.add_argument("--no-sync", action="store_true", help="Disable background Track C sync loop")
    args = parser.parse_args()

    settings = get_local_settings()
    host = args.host or settings.local_core_host
    port = args.port or settings.local_core_port

    storage = LocalCoreStorage(
        db_path=settings.local_core_db_path,
        privacy_strict_mode=settings.privacy_strict_mode,
        fake_work_idle_threshold_sec=settings.fake_work_idle_threshold_sec,
    )
    sync_client = CloudSyncClient(
        storage,
        cloud_api_url=settings.cloud_api_url,
        access_token=settings.cloud_access_token,
        username=settings.cloud_username,
        password=settings.cloud_password,
    )
    app = create_app(storage=storage, sync_client=sync_client)

    stop_event = threading.Event()
    threads: list[threading.Thread] = []

    if not args.no_os_agent:
        on_fatigue = (
            (lambda msg: send_windows_toast("Discipline Engine — Predictive Fatigue Nudge", msg))
            if settings.enable_desktop_notifications
            else None
        )
        agent = OSActivityAgent(
            storage,
            poll_interval_sec=settings.poll_interval_sec,
            flush_interval_sec=settings.agent_flush_interval_sec,
            on_fatigue_alert=on_fatigue,
        )
        t_agent = threading.Thread(
            target=agent.run_until_stopped,
            args=(stop_event,),
            name="trackb-os-agent",
            daemon=True,
        )
        t_agent.start()
        threads.append(t_agent)
        logger.info("OS Agent polling started (interval=%.1fs)", settings.poll_interval_sec)

    if not args.no_sync:
        t_sync = threading.Thread(
            target=sync_client.run_until_stopped,
            args=(stop_event, settings.sync_interval_sec),
            name="trackb-cloud-sync",
            daemon=True,
        )
        t_sync.start()
        threads.append(t_sync)
        logger.info("Cloud sync worker started (target=%s)", settings.cloud_api_url)

    try:
        uvicorn.run(app, host=host, port=port, log_level="info")
    finally:
        stop_event.set()
        for t in threads:
            t.join(timeout=2.0)
        sync_client.close()
        storage.close()


if __name__ == "__main__":
    main()
