# Weekly Meal Planner

Plan a week of meals, adjust every recipe to your taste, add your own recipes, and cook step by step, written for someone who has never cooked. Use it in a normal browser or install it on an iPhone from Safari's **Share → Add to Home Screen**. It works offline, and with an account it keeps every device in step.

Romanian / English. Recipes are reflux-friendly by default, and the shopping list shows the shelf names used in Austrian supermarkets (Spar, Lidl, Billa).

## What it does

- **12 dinner recipes** each with a choice of meat and side dish.
- **Edit any recipe**:
  - swap an ingredient for one of its alternatives, change the amount, or remove it
  - add your own ingredients
  - rewrite any step in your own words
  - "Back to the original recipe" undoes all of it
- **1–6 servings.** Every quantity rescales, including amounts written inside the steps (for example the rice water, or "cook in 2 batches").
- **Beginner steps.** Each step has the exact hob setting (1–9 on an electric hob), a timer, what "done" looks like, why it matters, and safety notes. Cooking terms like *simmer* or *rest* are underlined; tap one for an explanation.
- **Cook mode.** One step per screen in large text, with a timer. Swipe or tap to move between steps, and the screen stays on.
- **Calories that follow your edits.** Swap, remove or add an ingredient and the kcal per serving changes. For your own ingredients, type the calories or look them up online; the lookup goes through the app's server, so nothing is sent from your phone to a third party.
- **Reflux note on every recipe.** It lists the common triggers the default version leaves out (tomato, citrus, raw onion, garlic, mustard, vinegar), and warns if you add one back.
- **Calendar weeks.** Every week has its own plan (breakfast, lunch, dinner for each day). Step back and forward with the arrows, or jump to this week. Nothing is planned in a week until you plan it.
- **Shopping list you can edit.** The list adds up the week's quantities and groups items by aisle. Tick items off, remove one you already have, type your own amount over the computed one, or add things that aren't in any recipe. "Put removed items back" undoes removals. The list belongs to the week shown, and syncs like everything else.
- **Sync between devices (optional).** Run the Python server and the phone and laptop share the same data. Without it, everything stays on the device; export/import a JSON backup instead.

## Architecture

```
shared/seed/        recipe content (JSON, bilingual)
shared/contract.ts  the request/response types shared by the app and the API
frontend/           TypeScript + React PWA, offline-first (IndexedDB)
  src/domain/         pure classes: Quantity, Recipe, RecipeVariant, RecipeResolver, StepRenderer,
                      cooking/* strategies, DietaryAdvisor, ShoppingListBuilder, MealPlan,
                      RecipeTextParser, UserRecipeBuilder, ...
  src/application/    use-case services + ports (interfaces), SyncService
  src/infrastructure/ IndexedDB / memory stores, HTTP sync gateway, seed loader
  src/ui/             thin React screens
  src/composition.ts  the only place concrete classes are wired together
worker/             Cloudflare Worker (TypeScript, Hono) + D1 database; wrangler.jsonc is in the repo root
  src/http → src/services → src/repositories (ports) → D1
  src/auth/           Cloudflare Access token verification
  migrations/         database schema
docs/cloudflare-setup.md   step-by-step deployment
```

| Principle | Where |
|---|---|
| Single responsibility | `RecipeResolver` applies your edits; `StepRenderer` writes the steps; `ShoppingListBuilder` adds quantities; `DietaryAdvisor` explains reflux triggers; `RecipeTextParser` reads pasted text. |
| Open/closed | Each way of cooking is a `CookingMethodStrategy` in a registry. A new cut of meat is a new class and one `register` call. |
| Liskov substitution | `MemoryDocumentStore` and `IndexedDbDocumentStore` pass the same contract test; the Worker's services run unchanged against any `DocumentRepository`. |
| Interface segregation | Small ports (`VariantReader`, `PlanStore`, `SyncGateway`, `Authenticator`, `DocumentRepository`, …). |
| Dependency inversion | Services get interfaces through constructors. `composition.ts` (app) and `worker/src/index.ts` (API) are the only places concrete classes are chosen. |

**Sync model.** Your data is a set of documents (recipe edits, own recipes, one plan per calendar week, preferences). Each carries the time of its last edit and the newest version wins. One browser holds one person's data: if someone else signs in on it, the previous person's local copy is dropped first.

## Run it

### Just the app (no account, data stays on the device)

```bash
cd frontend && npm ci && npm run dev
```

Open http://localhost:5173.

### The app with the API and database, locally

```bash
npm install && cp .dev.vars.example .dev.vars && npm run db:local
```

```bash
npm run dev
```

Open http://localhost:8787. `.dev.vars` switches the login off for local work only. Run these from the repository root.

### Put it online

Follow [docs/cloudflare-setup.md](docs/cloudflare-setup.md): Cloudflare hosts the app and the database, and Access provides the login for the people you list.

## Tests

```bash
cd frontend && npm test
```

```bash
cd worker && npm test
```

Browser tests (need the Worker running as above):

```bash
cd frontend && node e2e/iphone.e2e.cjs http://localhost:8787
```

```bash
cd frontend && node e2e/sync.e2e.cjs http://localhost:8787
```

## Limits

- iOS may clear a home-screen app's data if it isn't opened for several weeks. With an account the data is safe on the server; without one, export a backup now and then.
- Calories are estimates. A built-in recipe starts from its cookbook figure and moves by what your edits add or remove, using typical values per 100 g. Your own recipes are summed from their ingredients. An ingredient with no calories yet makes the total show as "≥" until you type its value or look it up (Open Food Facts, a community database whose labels can contain mistakes).
- Pasted recipe steps are kept exactly as written; the app does not rewrite them into beginner detail.
