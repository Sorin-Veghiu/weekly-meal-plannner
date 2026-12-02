from app.schemas.sync import Document


class InMemoryDocumentRepository:
    """Used in tests; satisfies the same contract as the SQL repository."""

    def __init__(self) -> None:
        self._docs: dict[tuple[str, str], Document] = {}

    def get(self, kind: str, key: str) -> Document | None:
        d = self._docs.get((kind, key))
        return d.model_copy(deep=True) if d else None

    def upsert(self, doc: Document) -> None:
        self._docs[(doc.kind, doc.key)] = doc.model_copy(deep=True)

    def list_all(self) -> list[Document]:
        return [d.model_copy(deep=True) for d in self._docs.values()]

    def count(self) -> int:
        return len(self._docs)
