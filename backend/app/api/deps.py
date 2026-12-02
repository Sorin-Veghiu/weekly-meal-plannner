import secrets
from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlmodel import Session

from app.config import Settings
from app.repositories.sql import SqlDocumentRepository
from app.services.catalog_service import CatalogService
from app.services.sync_service import SyncService

bearer = HTTPBearer(auto_error=False)


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_session(request: Request) -> Iterator[Session]:
    with Session(request.app.state.engine) as session:
        yield session


def get_sync_service(session: Annotated[Session, Depends(get_session)]) -> SyncService:
    return SyncService(SqlDocumentRepository(session))


def get_catalog(request: Request) -> CatalogService:
    return request.app.state.catalog


def require_token(
    settings: Annotated[Settings, Depends(get_settings)],
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> None:
    if creds is None or not secrets.compare_digest(creds.credentials.encode(), settings.token.encode()):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or missing token",
                            headers={"WWW-Authenticate": "Bearer"})
