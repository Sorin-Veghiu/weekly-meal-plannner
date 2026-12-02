from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Configuration from environment variables prefixed WMP_."""

    model_config = SettingsConfigDict(env_prefix="WMP_", env_file=".env", extra="ignore")

    token: str = ""
    """Personal bearer token. Required: the API refuses to start without one."""
    database_url: str = "sqlite:///./data/weekly-meal-planner.db"
    cors_origins: list[str] = ["http://localhost:5173", "http://localhost:4173"]
    seed_dir: Path = ROOT / "shared" / "seed"
    static_dir: Path | None = None
    """If set, the built PWA is served from here so one process hosts everything."""
