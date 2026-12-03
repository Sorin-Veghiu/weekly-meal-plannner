import pytest

from app.config import Settings
from app.main import create_app


def test_health_is_public(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "documents": 0}


def test_sync_requires_token(client):
    assert client.post("/api/sync", json={"documents": []}).status_code == 401
    bad = client.post("/api/sync", json={"documents": []}, headers={"Authorization": "Bearer nope"})
    assert bad.status_code == 401


def test_sync_round_trip_between_devices(client, auth):
    phone = {"kind": "variant", "key": "r2", "data": {"recipeId": "r2", "protein": "turkey_breast"}, "updated_at": 100}
    r = client.post("/api/sync", json={"documents": [phone]}, headers=auth)
    assert r.status_code == 200
    assert r.json()["accepted"] == 1

    laptop = client.post("/api/sync", json={"documents": []}, headers=auth).json()
    assert laptop["documents"] == [phone]

    stale = {**phone, "data": {"recipeId": "r2", "protein": "chicken_thigh"}, "updated_at": 50}
    after = client.post("/api/sync", json={"documents": [stale]}, headers=auth).json()
    assert after["accepted"] == 0
    assert after["documents"][0]["data"]["protein"] == "turkey_breast"
    assert client.get("/api/documents", headers=auth).json() == [phone]


def test_rejects_unknown_kinds_and_local_documents(client, auth):
    bad = {"kind": "local", "key": "sync", "data": {"token": "x"}, "updated_at": 1}
    assert client.post("/api/sync", json={"documents": [bad]}, headers=auth).status_code == 422


def test_catalog_serves_shared_seed(client):
    recipes = client.get("/api/catalog/recipes").json()
    assert len(recipes) == 12
    assert client.get("/api/catalog/recipes/r1").json()["title"]["en"].startswith("Warm chicken")
    assert client.get("/api/catalog/recipes/nope").status_code == 404


def test_refuses_to_start_without_strong_token(tmp_path):
    with pytest.raises(RuntimeError):
        create_app(Settings(token="short", database_url=f"sqlite:///{tmp_path}/x.db"))


def test_data_persists_across_restarts(tmp_path, auth):
    from fastapi.testclient import TestClient

    from tests.conftest import TOKEN
    url = f"sqlite:///{tmp_path}/p.db"
    doc = {"kind": "plan", "key": "week", "data": {"entries": []}, "updated_at": 7}
    with TestClient(create_app(Settings(token=TOKEN, database_url=url))) as c:
        c.post("/api/sync", json={"documents": [doc]}, headers=auth)
    with TestClient(create_app(Settings(token=TOKEN, database_url=url))) as c:
        assert c.get("/api/documents", headers=auth).json() == [doc]


def test_user_recipes_sync_between_devices(client, auth):
    recipe = {"kind": "recipe", "key": "u-abc", "data": {"recipe": {"id": "u-abc", "source": "X"}, "items": {}}, "updated_at": 5}
    assert client.post("/api/sync", json={"documents": [recipe]}, headers=auth).json()["accepted"] == 1
    other = client.post("/api/sync", json={"documents": []}, headers=auth).json()
    assert other["documents"] == [recipe]
