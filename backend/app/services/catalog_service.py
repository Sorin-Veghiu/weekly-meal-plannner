import json
from functools import cached_property
from pathlib import Path
from typing import Any

SEED_FILES = ("items", "recipes", "glossary", "tools", "side-dishes", "dietary")


class CatalogService:
    """Serves the same recipe content the PWA bundles (single source: shared/seed)."""

    def __init__(self, seed_dir: Path) -> None:
        self._dir = seed_dir

    @cached_property
    def bundle(self) -> dict[str, Any]:
        return {name: json.loads((self._dir / f"{name}.json").read_text(encoding="utf-8")) for name in SEED_FILES}

    def recipes(self) -> list[dict[str, Any]]:
        return self.bundle["recipes"]

    def recipe(self, recipe_id: str) -> dict[str, Any] | None:
        return next((r for r in self.recipes() if r["id"] == recipe_id), None)
