from app.repositories.memory import InMemoryDocumentRepository
from app.schemas.sync import Document
from app.services.sync_service import SyncService


def doc(key, t, v):
    return Document(kind="variant", key=key, data={"v": v}, updated_at=t)


def test_newer_wins_older_is_ignored():
    svc = SyncService(InMemoryDocumentRepository(), clock=lambda: 10.0)
    assert svc.sync([doc("r1", 5, "a")]).accepted == 1
    res = svc.sync([doc("r1", 3, "stale")])
    assert res.accepted == 0
    assert res.documents[0].data == {"v": "a"}
    assert res.server_time == 10000
    assert svc.sync([doc("r1", 6, "b")]).documents[0].data == {"v": "b"}


def test_returns_documents_from_other_devices():
    svc = SyncService(InMemoryDocumentRepository())
    svc.sync([doc("r1", 1, "phone")])
    res = svc.sync([doc("r2", 1, "laptop")])
    assert {d.key for d in res.documents} == {"r1", "r2"}
