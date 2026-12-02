import pytest
from sqlmodel import Session, SQLModel, create_engine

from app.repositories.memory import InMemoryDocumentRepository
from app.repositories.sql import SqlDocumentRepository
from app.schemas.sync import Document


def sql_repo():
    engine = create_engine("sqlite://")
    SQLModel.metadata.create_all(engine)
    return SqlDocumentRepository(Session(engine))


@pytest.mark.parametrize("make", [InMemoryDocumentRepository, sql_repo], ids=["memory", "sql"])
def test_repository_contract(make):
    repo = make()
    assert repo.get("variant", "r1") is None
    repo.upsert(Document(kind="variant", key="r1", data={"a": 1}, updated_at=1))
    repo.upsert(Document(kind="variant", key="r1", data={"a": 2}, updated_at=2))
    repo.upsert(Document(kind="plan", key="r1", data={}, updated_at=3))
    assert repo.get("variant", "r1").data == {"a": 2}
    assert repo.count() == 2
    assert {(d.kind, d.key) for d in repo.list_all()} == {("variant", "r1"), ("plan", "r1")}
