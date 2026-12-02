import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

TOKEN = "test-token-0123456789"


@pytest.fixture
def client(tmp_path):
    app = create_app(Settings(token=TOKEN, database_url=f"sqlite:///{tmp_path}/t.db"))
    with TestClient(app) as c:
        yield c


@pytest.fixture
def auth():
    return {"Authorization": f"Bearer {TOKEN}"}
