from typing import Protocol

from app.schemas.sync import Document


class DocumentRepository(Protocol):
    """Storage port. Services depend on this, never on SQL directly."""

    def get(self, kind: str, key: str) -> Document | None: ...

    def upsert(self, doc: Document) -> None: ...

    def list_all(self) -> list[Document]: ...

    def count(self) -> int: ...
