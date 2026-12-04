# Weekly Meal Planner

Plan a week of meals, adjust every recipe to your taste, add your own recipes, and cook step by step, written for someone who has never cooked. Use it in a normal browser or install it on an iPhone from Safari's **Share → Add to Home Screen**. It works offline, and with an account it keeps every device in step.

Romanian / English. Recipes are reflux-friendly by default, and the shopping list shows the shelf names used in Austrian supermarkets (Spar, Lidl, Billa).

## What it does

- **12 dinner recipes** (from the *Cine rapide* planner), each with a choice of meat and side dish.
- **Edit any recipe**: swap an ingredient, change an amount, remove one, add your own, rewrite any step. "Back to the original recipe" undoes it all.
- **Add your own recipes by pasting text** (English or Romanian). The app reads title, servings, ingredients and steps, matches ingredients to the built-in ones, and shows you how it understood them before saving.
- **1–6 servings.** Every quantity rescales, including amounts written inside the steps.
- **Beginner steps.** Hob setting (1–9), timer, what "done" looks like, why it matters, safety notes. Cooking terms are underlined; tap one for an explanation.
- **Cook mode.** One step per screen in large text, with a timer. The screen stays on.
- **Reflux note on every recipe**, listing the common triggers the default version leaves out, and a warning if you add one back.
- **Week plan** with breakfast, lunch and dinner for each day, and a **shopping list** that adds up quantities across the week and groups them by aisle.
- **Accounts and sync.** Each person signs in (Cloudflare Access) and gets their own recipes, edits, plans and lists on every device. Without an account the app keeps everything on the device; export/import a JSON backup instead.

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
worker/             Cloudflare Worker (TypeScript, Hono) + D1 database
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

**Sync model.** Your data is a set of documents (recipe edits, own recipes, the plan, preferences). Each carries the time of its last edit and the newest version wins. One browser holds one person's data: if someone else signs in on it, the previous person's local copy is dropped first.

## Run it

### Just the app (no account, data stays on the device)

```bash
cd frontend && npm ci && npm run dev
```

Open http://localhost:5173.

### The app with the API and database, locally

```bash
cd frontend && npm ci && npm run build
```

```bash
cd worker && npm ci && cp .dev.vars.example .dev.vars && npx wrangler d1 migrations apply DB --local && npx wrangler dev
```

Open http://localhost:8787. `.dev.vars` switches the login off for local work only.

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
- Calories are the cookbooks' figures per serving and are not recalculated when you edit ingredients. Own recipes show no calories.
- Pasted recipe steps are kept exactly as written; the app does not rewrite them into beginner detail.
