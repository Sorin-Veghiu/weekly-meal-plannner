import time
from collections.abc import Callable

from app.repositories.base import DocumentRepository
from app.schemas.sync import Document, SyncResponse


class SyncService:
    """Last-write-wins merge between a device and the server.

    The client sends everything it has; the server keeps whichever version of each
    document is newer and returns the full merged set (a personal dataset is small).
    """

    def __init__(self, repo: DocumentRepository, clock: Callable[[], float] = time.time) -> None:
        self._repo = repo
        self._clock = clock

    def sync(self, incoming: list[Document]) -> SyncResponse:
        accepted = 0
        for doc in incoming:
            current = self._repo.get(doc.kind, doc.key)
            if current is None or doc.updated_at > current.updated_at:
                self._repo.upsert(doc)
                accepted += 1
        return SyncResponse(
            documents=self._repo.list_all(),
            server_time=int(self._clock() * 1000),
            accepted=accepted,
        )

    def all(self) -> list[Document]:
        return self._repo.list_all()

    def count(self) -> int:
        return self._repo.count()
