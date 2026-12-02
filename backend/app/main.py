from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlmodel import SQLModel, create_engine

from app.api.routes import router
from app.config import Settings
from app.models.document import DocumentRow  # noqa: F401  (registers the table)
from app.services.catalog_service import CatalogService


def create_app(settings: Settings | None = None) -> FastAPI:
    """App factory: wiring lives here, so tests can inject their own settings."""
    settings = settings or Settings()
    if not settings.token or len(settings.token) < 16:
        raise RuntimeError("Set WMP_TOKEN to a random secret of at least 16 characters")

    if settings.database_url.startswith("sqlite:///"):
        Path(settings.database_url.removeprefix("sqlite:///")).parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(settings.database_url, connect_args={"check_same_thread": False}
                           if settings.database_url.startswith("sqlite") else {})
    SQLModel.metadata.create_all(engine)

    app = FastAPI(title="Weekly Meal Planner API", version="1.0.0")
    app.state.settings = settings
    app.state.engine = engine
    app.state.catalog = CatalogService(settings.seed_dir)

    app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_methods=["GET", "POST"],
                       allow_headers=["Authorization", "Content-Type"])
    app.include_router(router)

    if settings.static_dir and settings.static_dir.is_dir():
        app.mount("/", StaticFiles(directory=settings.static_dir, html=True), name="pwa")
    return app
