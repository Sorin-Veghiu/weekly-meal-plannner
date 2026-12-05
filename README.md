# Weekly Meal Planner

A meal planner for a household: plan the week, adjust every recipe to your taste, cook step by step with timers, and keep two phones in step. Use it in a browser or install it on an iPhone from Safari's **Share → Add to Home Screen**. It works offline; with an account, everything syncs.

Romanian / English. The shopping list shows the shelf names used in Austrian supermarkets (Spar, Lidl, Billa).

## What it does

- **Recipes with choices.** Pick the meat and side dish, swap an ingredient for an alternative, change amounts, remove ingredients, add your own, or rewrite a step. "Back to the original recipe" undoes all of it. You can also add whole recipes of your own.
- **1–6 servings.** Every quantity rescales, including amounts written inside the steps.
- **Beginner steps.** Each step has the hob setting (1–9), a timer, what "done" looks like, why it matters, and safety notes. Cooking terms are underlined; tap one for an explanation.
- **Sensitivity icons.** Ingredients that are common reflux triggers (tomato, citrus, raw onion, garlic, mustard, vinegar, chili, fatty food) or contain lactose, gluten or egg carry an icon, with a legend on each recipe. Nothing is removed for you: keep, swap or remove each ingredient yourself.
- **Calories that follow your edits**, with a lookup for your own ingredients that goes through the app's server.
- **Weekly plans.** Each calendar week has its own breakfast, lunch and dinner plan.
- **Shopping list** that adds up the week, groups items by aisle, and lets you tick, remove, override or add items.
- **Cook mode.** Big text, one step per screen, several timers running at once, steps marked done in any order, and a loud alarm when a timer ends. The screen stays on. Progress resets when you finish the meal.
- **Cook together.** Two phones cook the same recipe: each sees which steps the other has done and which timers are running. A timer rings for the person who started it.
- **Shared space.** Invite your partner: plans, recipes, edits and the shopping list are shared; language stays personal.
- **Suggest a meal.** Propose a recipe for the next breakfast, lunch or dinner; the other person accepts or declines.
- **Favourites.** Each person has their own ♥ list, and a shared list shows what either of you likes.
- **Notifications and history.** When one person changes something, the other gets a notification saying who changed what, and the app keeps a history of changes.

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
| Single responsibility | `RecipeResolver` applies your edits; `StepRenderer` writes the steps; `ShoppingListBuilder` adds quantities; `DietaryAdvisor` explains reflux triggers; `SensitivityTagger` marks intolerances; `RecipeTextParser` reads pasted text. |
| Open/closed | Each way of cooking is a `CookingMethodStrategy` in a registry. A new cut of meat is a new class and one `register` call. |
| Liskov substitution | `MemoryDocumentStore` and `IndexedDbDocumentStore` pass the same contract test; the Worker's services run unchanged against any `DocumentRepository`. |
| Interface segregation | Small ports (`VariantReader`, `PlanStore`, `SyncGateway`, `Authenticator`, `DocumentRepository`, …). |
| Dependency inversion | Services get interfaces through constructors. `composition.ts` (app) and `worker/src/index.ts` (API) are the only places concrete classes are chosen. |

**Sync model.** Your data is a set of documents (recipe edits, own recipes, one plan per calendar week, cook progress, proposals, favourites, preferences). Each carries the time of its last edit and the newest version wins. One browser holds one person's data: if someone else signs in on it, the previous person's local copy is dropped first.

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

- On iPhone, notifications follow the silent switch: with the phone on silent they arrive without sound. Only native apps can ring through silent mode. Inside the open app, the timer alarm does play on silent.
- iOS pauses the app when the phone is locked, so a timer rings when you unlock or open the app, not on the lock screen.
- iOS may clear a home-screen app's data if it isn't opened for several weeks. With an account the data is safe on the server; without one, export a backup now and then.
- Calories are estimates. A built-in recipe starts from its cookbook figure and moves by what your edits add or remove, using typical values per 100 g. Your own recipes are summed from their ingredients. An ingredient with no calories yet makes the total show as "≥" until you type its value or look it up (Open Food Facts, a community database whose labels can contain mistakes).
- Pasted recipe steps are kept exactly as written; the app does not rewrite them into beginner detail.
