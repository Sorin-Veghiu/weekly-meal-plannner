"""Write openapi.json so the frontend can generate its DTO types (npm run gen:api)."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402

app = create_app(Settings(token="x" * 32, database_url="sqlite:///:memory:"))
out = Path(__file__).resolve().parents[1] / "openapi.json"
out.write_text(json.dumps(app.openapi(), indent=2))
print(f"wrote {out}")
