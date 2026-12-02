from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException

from app.api.deps import get_catalog, get_sync_service, require_token
from app.schemas.sync import Document, Health, SyncRequest, SyncResponse
from app.services.catalog_service import CatalogService
from app.services.sync_service import SyncService

router = APIRouter(prefix="/api")
Sync = Annotated[SyncService, Depends(get_sync_service)]
Catalog = Annotated[CatalogService, Depends(get_catalog)]


@router.get("/health", response_model=Health, tags=["meta"])
def health(sync: Sync) -> Health:
    return Health(documents=sync.count())


@router.post("/sync", response_model=SyncResponse, dependencies=[Depends(require_token)], tags=["sync"])
def sync(body: SyncRequest, svc: Sync) -> SyncResponse:
    """Send all local documents, receive the merged set (newest version of each wins)."""
    return svc.sync(body.documents)


@router.get("/documents", response_model=list[Document], dependencies=[Depends(require_token)], tags=["sync"])
def documents(svc: Sync) -> list[Document]:
    return svc.all()


@router.get("/catalog/recipes", tags=["catalog"])
def recipes(catalog: Catalog) -> list[dict[str, Any]]:
    return catalog.recipes()


@router.get("/catalog/recipes/{recipe_id}", tags=["catalog"])
def recipe(recipe_id: str, catalog: Catalog) -> dict[str, Any]:
    r = catalog.recipe(recipe_id)
    if r is None:
        raise HTTPException(status_code=404, detail="Recipe not found")
    return r
