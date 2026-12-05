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

The Worker's name in Cloudflare must be the same as the `name` in `worker/wrangler.jsonc` (currently
`weekly-meal-plannner`, matching the repository). If the build says the names do not match, change the file.

## 1. Build settings (Worker → Settings → Builds)

The repository is built to work with Cloudflare's **default** commands. Wrangler reads `wrangler.jsonc` in the
repository root and builds the frontend itself, so nothing needs to be typed in:

| Setting | Value |
|---|---|
| Root directory | `/` |
| Build command | *(leave empty)* |
| Deploy command | `npx wrangler deploy` |
| Non-production branch (preview) command | `npx wrangler preview` (Cloudflare's new default) |

If you changed any of these earlier, put them back. A custom build command or a root directory other than `/`
is what makes builds fail ("Missing entry-point to Worker script").

Cloudflare now requires a `previews` block in `wrangler.jsonc` (even an empty one) and does **not** copy production
settings into previews. Ours defines the variables and a separate database, `weekly-meal-planner-preview`
(empty, same tables), so a branch can never touch real data. When you fill in the Access values, set them in both
`vars` and `previews.vars`. Preview URLs are public unless you protect them with Access. When the schema changes,
apply the new migration to both databases.

## 2. Create the database

The D1 database `weekly-meal-planner` exists and its ID is in `wrangler.jsonc` (the ID is not a secret).
The tables from `worker/migrations/0001_init.sql` are already created and recorded as applied.

Later migrations are **not** applied by the default deploy command. When a new file appears in
`worker/migrations/`, apply it before or right after merging, either by asking Claude (which can run it with the
Cloudflare connector) or yourself from the repository root after `npm install` and `npx wrangler login`:

```bash
npx wrangler d1 migrations apply DB --remote
```

## 3. Create the login (Cloudflare Access)

1. Cloudflare dashboard → **Zero Trust** (first time: choose a *team name*, free plan).
2. Access → **Applications** → Add an application → **Self-hosted**.
3. Application domain: the address of your Worker (see "Address" below).
4. Add a policy: **Allow**, selector **Emails**, and list the email address of every person who may use the app
   (you, your wife, each friend). Anyone not listed cannot get in. To add or remove people later, edit this list.
5. Login method: **One-time PIN** (Cloudflare emails a code; no passwords anywhere).
6. Save, then open the application and copy its **Application Audience (AUD) Tag**.
7. Your **team domain** is `<team name>.cloudflareaccess.com` (Zero Trust → Settings).

Put both into `wrangler.jsonc` (in the repository root):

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

## Sharing with your partner (shared space)

In the app: Settings → Shared space → enter their email → Invite. They open the app, see the invitation in the same place and tap Join.

- They must **also** be in the Access policy (Include → Emails), or Cloudflare stops them before the app is reached.
- Joining replaces the plans and recipes on their phone with the shared ones; their old ones stay on the server and return if they leave.
- Plans, recipes (including edits) and the shopping list are shared; language and default servings stay personal.
- If two people edit the same week at the same moment, the last save wins.
- New database tables: apply `worker/migrations/0002_spaces.sql` to every database (production and preview) before using it.

## Notifications

Settings → Notifications → "Turn on notifications" on each phone. The other person then gets a notification when someone changes the shared plan or recipes (at most one every 10 minutes per person).

- **iPhone:** only works for the app added to the Home Screen (Share → Add to Home Screen) and opened from there, on iOS 16.4 or newer.
- **Nothing to configure:** the server creates its own sending key the first time it is needed and keeps it in the database (table `push_keys`). It is not in the repository and there is no secret to set in the dashboard.
- **Database:** apply `worker/migrations/0003_push.sql` to every database (production and preview) before using it.
- Notifications are sent through Apple's, Google's or Mozilla's push service. Only their official addresses are accepted.

## Running it on your computer

```bash
npm install && cp .dev.vars.example .dev.vars && npm run db:local
```

```bash
npm run dev
```

Everything runs from the repository root. The first start builds the frontend for you. Open http://localhost:8787. `.dev.vars` turns the login off for local work and lets you pretend to be someone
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
