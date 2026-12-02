# Weekly Meal Planner

Plan a week of dinners, adjust every recipe to your taste, and cook it step by step, written for someone who has never cooked. You can use it in a normal browser or install it on an iPhone from Safari's **Share → Add to Home Screen**. It works offline.

Romanian / English. Recipes are reflux-friendly by default, and the shopping list shows the shelf names used in Austrian supermarkets (Spar, Lidl, Billa).

## What it does

- **12 dinner recipes** (from the *Cine rapide* planner), each with a choice of meat and side dish.
- **Edit any recipe**:
  - swap an ingredient for one of its alternatives, change the amount, or remove it
  - add your own ingredients
  - rewrite any step in your own words
  - "Back to the original recipe" undoes all of it
- **1–6 servings.** Every quantity rescales, including amounts written inside the steps (for example the rice water, or "cook in 2 batches").
- **Beginner steps.** Each step has the exact hob setting (1–9 on an electric hob), a timer, what "done" looks like, why it matters, and safety notes. Cooking terms like *simmer* or *rest* are underlined; tap one for an explanation.
- **Cook mode.** One step per screen in large text, with a timer. Swipe or tap to move between steps, and the screen stays on.
- **Reflux note on every recipe.** It lists the common triggers the default version leaves out (tomato, citrus, raw onion, garlic, mustard, vinegar), and warns if you add one back.
- **Week plan and shopping list.** The list adds up quantities across the week, groups items by aisle, lets you tick items off, and can be shared.
- **Sync between devices (optional).** Run the Python server and the phone and laptop share the same data. Without it, everything stays on the device; export/import a JSON backup instead.

## Architecture

```
shared/seed/        recipe content (JSON, bilingual) — single source for app and API
frontend/           TypeScript + React PWA
  src/domain/         pure classes: Quantity, Recipe, RecipeVariant, RecipeResolver,
                      StepRenderer, cooking/* strategies, DietaryAdvisor,
                      ShoppingListBuilder, MealPlan, GlossaryLinker, RecipeQuery
  src/application/    use-case services + ports (interfaces)
  src/infrastructure/ IndexedDB / memory stores, HTTP sync gateway, seed loader
  src/ui/             thin React screens
  src/composition.ts  the only place concrete classes are wired together
backend/            Python FastAPI (optional sync server)
  app/api → app/services → app/repositories (Protocol) → app/models (SQLModel/SQLite)
```

How SOLID shows up in the code:

| Principle | Where |
|---|---|
| Single responsibility | `RecipeResolver` applies your edits and servings; `StepRenderer` writes the steps; `ShoppingListBuilder` adds up quantities; `DietaryAdvisor` explains reflux triggers; `ShelfNameResolver` looks up Austrian shelf names. |
| Open/closed | Each way of cooking (`StripPanFry`, `SteakSear`, `MinceBrown`, `OvenRoast`, `AbsorptionRice`, …) is a `CookingMethodStrategy` in a registry. A new cut of meat means a new class and one `register` call. |
| Liskov substitution | `MemoryDocumentStore` and `IndexedDbDocumentStore` (frontend), and `InMemoryDocumentRepository` and `SqlDocumentRepository` (backend), each pass the same contract test. |
| Interface segregation | Separate small ports (`VariantReader`, `VariantWriter`, `PlanStore`, `PreferencesStore`, `SyncSettingsStore`, `DocumentSet`, `SyncGateway`) instead of one large repository interface. |
| Dependency inversion | Services receive interfaces through their constructors. `composition.ts` (frontend) and `create_app` / `deps.py` (backend) are the only places concrete classes are chosen. |

The frontend's API types are generated from the backend's OpenAPI schema (`npm run gen:api`), so the request/response shapes are defined once.

**Sync model.** Documents are your recipe variants, the week plan and preferences. Each carries the time of its last edit, and the newest version wins. The sync token and server address never leave the device.

## Run it

### Frontend only (no server)

```bash
cd frontend && npm ci && npm run dev
```

Open http://localhost:5173. To put it on your iPhone, publish it on any HTTPS static host. GitHub Pages works: push to `main`, enable Pages ("GitHub Actions" source), and `.github/workflows/ci.yml` builds and deploys it.

### Full stack with Docker (HTTPS via Caddy)

```bash
cp .env.example .env
```

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(24))"
```

Put that token in `.env` as `WMP_TOKEN`. Set `WMP_DOMAIN` to a domain that points at the machine, or leave it as `localhost`.

```bash
docker compose up -d --build
```

Open `https://<your domain>` on the phone, then go to **Settings → Sync** and enter the same address and the token.

### Backend for development

```bash
cd backend && uv sync && WMP_TOKEN=dev-token-0123456789 WMP_STATIC_DIR=../frontend/dist uv run uvicorn app.main:create_app --factory --reload
```

## Tests

```bash
cd frontend && npm test
```

```bash
cd backend && uv run pytest
```

The end-to-end scripts need a running server:

```bash
cd frontend && node e2e/iphone.e2e.cjs http://localhost:8000
```

```bash
cd frontend && node e2e/sync.e2e.cjs http://localhost:8000 <token>
```

## Limits

- iOS may clear a home-screen app's data if it isn't opened for several weeks. Use sync, or export a backup now and then.
- Calories are the cookbooks' figures per serving. They are not recalculated when you edit ingredients.

## License

MIT, see [LICENSE](LICENSE).
