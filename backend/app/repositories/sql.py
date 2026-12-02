from sqlalchemy import func
from sqlmodel import Session, select

from app.models.document import DocumentRow
from app.schemas.sync import Document


class SqlDocumentRepository:
    """SQLite (or any SQLAlchemy URL) implementation of DocumentRepository."""

    def __init__(self, session: Session) -> None:
        self._s = session

    def get(self, kind: str, key: str) -> Document | None:
        row = self._s.get(DocumentRow, (kind, key))
        return self._to_doc(row) if row else None

    def upsert(self, doc: Document) -> None:
        row = self._s.get(DocumentRow, (doc.kind, doc.key))
        if row is None:
            row = DocumentRow(kind=doc.kind, key=doc.key, data=doc.data, updated_at=doc.updated_at)
        else:
            row.data = doc.data
            row.updated_at = doc.updated_at
        self._s.add(row)
        self._s.commit()

    def list_all(self) -> list[Document]:
        return [self._to_doc(r) for r in self._s.exec(select(DocumentRow)).all()]

    def count(self) -> int:
        return self._s.exec(select(func.count()).select_from(DocumentRow)).one()

    @staticmethod
    def _to_doc(row: DocumentRow) -> Document:
        return Document(kind=row.kind, key=row.key, data=row.data, updated_at=row.updated_at)  # type: ignore[arg-type]
