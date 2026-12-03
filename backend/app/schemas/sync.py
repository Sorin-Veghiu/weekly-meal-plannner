from typing import Any, Literal

from pydantic import BaseModel, Field

DocumentKind = Literal["variant", "plan", "prefs", "recipe"]


class Document(BaseModel):
    kind: DocumentKind
    key: str = Field(min_length=1, max_length=64)
    data: dict[str, Any]
    updated_at: int = Field(ge=0, description="ms since epoch, set by the client that made the change")


class SyncRequest(BaseModel):
    documents: list[Document] = Field(max_length=2000)


class SyncResponse(BaseModel):
    documents: list[Document]
    server_time: int
    accepted: int = Field(description="How many incoming documents were newer and stored")


class Health(BaseModel):
    status: Literal["ok"] = "ok"
    documents: int
