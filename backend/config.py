"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings for the Discipline Engine Track C backend."""

    model_config = SettingsConfigDict(
        env_file=("backend/.env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "sqlite:///./backend/discipline_engine.db"
    redis_url: str | None = None

    jwt_secret_key: str = "dev-secret-change-me-before-production-0123456789abcdef"
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = 1440

    rate_limit_ingest_per_min: int = 120
    rate_limit_api_per_min: int = 240

    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()
