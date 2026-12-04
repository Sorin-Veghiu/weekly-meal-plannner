# Deploying on Cloudflare (login for family and friends, one database per person)

What you get: the app on a Cloudflare address with HTTPS, a login page that only lets the people you list in,
and a database where **every person's recipes, edits, plans and lists are stored separately**.

```
Phone / laptop ──► Cloudflare Access (login page, email code)
                        │ only people on your list get through
                        ▼
                  One Worker (this repo)
                    ├─ serves the app (frontend/dist)
                    └─ /api/*  checks the login proof again, then reads/writes
                        ▼
                  D1 database  (users, documents — every row belongs to one person)
```

Nothing here costs money on Cloudflare's free plans at this size [Likely — check the current limits for
Workers, D1 and Zero Trust on cloudflare.com before relying on it].

## Before you start

You need the Cloudflare account with this GitHub repository connected as a **Worker** (Workers & Pages →
Create → Import a repository). If you made a *Pages* project instead, create a Worker project: this setup uses
Workers with static files, not Pages.

The Worker's name in Cloudflare must be **`weekly-meal-planner`** (the `name` in `worker/wrangler.jsonc`).
If the build says the name does not match, rename the Worker in Cloudflare or change the name in that file.

## 1. Build settings (Worker → Settings → Builds)

| Setting | Value |
|---|---|
| Root directory | `/` |
| Build command | `npm --prefix frontend ci && npm --prefix frontend run build && npm --prefix worker ci` |
| Deploy command | `npm --prefix worker run deploy` |

The deploy command first applies the database migrations, then publishes. Re-running it is safe.

## 2. Create the database

Storage & Databases → **D1 SQL database** → Create → name it `weekly-meal-planner`.
Copy its **Database ID** and paste it into `worker/wrangler.jsonc` instead of `REPLACE_WITH_D1_DATABASE_ID`
(you can edit the file in GitHub's web editor and commit to `main`). The ID is not a secret.

## 3. Create the login (Cloudflare Access)

1. Cloudflare dashboard → **Zero Trust** (first time: choose a *team name*, free plan).
2. Access → **Applications** → Add an application → **Self-hosted**.
3. Application domain: the address of your Worker (see "Address" below).
4. Add a policy: **Allow**, selector **Emails**, and list the email address of every person who may use the app
   (you, your wife, each friend). Anyone not listed cannot get in. To add or remove people later, edit this list.
5. Login method: **One-time PIN** (Cloudflare emails a code; no passwords anywhere).
6. Save, then open the application and copy its **Application Audience (AUD) Tag**.
7. Your **team domain** is `<team name>.cloudflareaccess.com` (Zero Trust → Settings).

Put both into `worker/wrangler.jsonc`:

```jsonc
"vars": {
  "ACCESS_TEAM_DOMAIN": "yourteam.cloudflareaccess.com",
  "ACCESS_AUD": "the long AUD tag"
}
```

Commit to `main`. Cloudflare builds and deploys. Until both values are filled in, the API refuses every request
(the app still works, on that device only).

### Address

- **Custom domain (recommended):** Worker → Settings → Domains & Routes → add a domain you own in Cloudflare.
  Use that address in step 3.
- **`*.workers.dev` address:** it works too. Turn on **Cloudflare Access** for it under the Worker's
  Domains & Routes settings, which creates the Access application for you. Then use that application's AUD tag.

The Worker checks the login proof itself, so an address that was left unprotected still cannot read anyone's data.

## 4. Try it

1. Open the address on your laptop → Access asks for your email → type the code → the app opens.
2. Settings shows **Synced** and your email.
3. Open it on your phone in Safari, sign in, then **Share → Add to Home Screen**.
4. Change something on one device; **Settings → Sync now** on the other shows it.

On the iPhone home-screen app, test that signing in works and that the app keeps working after you leave it
for a day. If the login does not behave inside the home-screen app, open the address in Safari once to sign in again.

## Running it on your computer

```bash
cd frontend && npm ci && npm run build
```

```bash
cd worker && npm ci && cp .dev.vars.example .dev.vars && npx wrangler d1 migrations apply DB --local && npx wrangler dev
```

Open http://localhost:8787. `.dev.vars` turns the login off for local work and lets you pretend to be someone
with an `X-Dev-User` header. **Never put `ENVIRONMENT=development` in `wrangler.jsonc` or the dashboard.**

## What protects what

- **Who may enter:** the Access policy (your email list).
- **Whose data is whose:** every database row carries the person's id, taken from the verified login, never from
  what the browser sends. The tests check that one person cannot read or overwrite another's data.
- **Second lock:** the Worker verifies Cloudflare's signed login proof on every request.
- **Limits:** request size, documents per request and per person, a wrong phone clock cannot plant a "newer" copy,
  cross-site writes are refused, and the pages send a strict Content-Security-Policy.
- **Shared devices:** *Sign out* uploads pending changes and then removes this device's copy.

Also worth adding in the dashboard (no code): a rate-limiting rule for `/api/*` (Security → WAF → Rate limiting).
