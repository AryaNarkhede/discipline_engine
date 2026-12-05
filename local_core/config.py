"""Runtime configuration for Track B (OS Agent & Local Core)."""

from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class LocalCoreSettings(BaseSettings):
    """Settings loaded from environment variables or local_core/.env."""

    model_config = SettingsConfigDict(
        env_file=("local_core/.env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    local_core_host: str = "127.0.0.1"
    local_core_port: int = 47291
    local_core_db_path: str = "local_core/local_core.db"

    cloud_api_url: str = "http://127.0.0.1:8000"
    cloud_access_token: str | None = None
    cloud_username: str | None = None
    cloud_password: str | None = None

    sync_interval_sec: int = 30
    poll_interval_sec: float = 2.0
    agent_flush_interval_sec: int = 15
    fake_work_idle_threshold_sec: int = 120
    privacy_strict_mode: bool = True
    enable_desktop_notifications: bool = True


@lru_cache(maxsize=1)
def get_local_settings() -> LocalCoreSettings:
    """Return cached Local Core settings instance."""
    return LocalCoreSettings()
