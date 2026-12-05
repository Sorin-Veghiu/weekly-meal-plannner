import type { ActivityService } from "../services/ActivityService";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { LIMITS, type MeResponse, type PushKeyResponse, type PushStatusResponse, type PushTestResponse, type NutritionSearchResponse, type SyncResponse, type WireDocument } from "../../../shared/contract";
import type { Authenticator, NutritionLookup, StoredDocument, User } from "../ports";
import { ServiceError } from "../ports";
import type { PushService } from "../services/PushService";
import type { SpaceService } from "../services/SpaceService";
import type { SyncService } from "../services/SyncService";
import { emailSchema, nutritionQuerySchema, ownerEmailSchema, pushEndpointSchema, pushSubscribeSchema, syncRequestSchema } from "./schemas";

export interface AppDeps {
  /** a function, so configuration errors surface as a clean 503 per request instead of crashing at startup */
  authenticator: () => Authenticator;
  sync: SyncService;
  space: SpaceService;
  push: PushService;
  activity: ActivityService;
  nutrition: NutritionLookup;
  clock: { now(): number };
}

type Vars = { user: User; email: string };

const toWire = (d: StoredDocument): WireDocument => ({ kind: d.kind, key: d.key, data: d.data, updated_at: d.updatedAt });

export function createApp(deps: AppDeps) {
  const app = new Hono<{ Variables: Vars }>();

  app.use("*", secureHeaders());
  app.use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });

  // A browser sends the Access cookie automatically, so refuse state-changing requests that did not come from our own pages.
  app.use("/api/*", async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      const origin = c.req.header("Origin");
      if (origin && origin !== new URL(c.req.url).origin) throw new ServiceError(403, "bad_origin");
      if (!c.req.header("Content-Type")?.startsWith("application/json")) throw new ServiceError(400, "json_required");
    }
    await next();
  });
  app.use("/api/*", bodyLimit({ maxSize: LIMITS.maxBodyBytes, onError: (c) => c.json({ error: "body_too_large" }, 413) }));

  app.get("/api/health", (c) => c.json({ status: "ok" }));

  // everything below needs a verified identity
  app.use("/api/*", async (c, next) => {
    if (c.req.path === "/api/health") return next();
    const identity = await deps.authenticator().authenticate(c.req.raw);
    if (!identity) throw new ServiceError(401, "unauthorized");
    c.set("email", identity.email);
    c.set("user", await deps.sync.userFor(identity));
    return next();
  });

  // Opening this address in the browser makes Access show its login page (the app's cached pages never reach the network),
  // and afterwards sends the person back to the app.
  app.get("/api/login", (c) => c.redirect("/", 302));

  app.get("/api/me", async (c) => {
    const scope = await deps.sync.scopeFor(c.get("user"));
    return c.json({ email: c.get("email"), scope, shared: scope !== c.get("user").id } satisfies MeResponse);
  });

  const bodyOf = async (c: { req: { json(): Promise<unknown> } }): Promise<unknown> => {
    try { return await c.req.json(); } catch { throw new ServiceError(400, "invalid_json"); }
  };
  const parse = <T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } }, body: unknown): T => {
    const r = schema.safeParse(body);
    if (!r.success) throw new ServiceError(400, "invalid_request");
    return r.data;
  };

  app.get("/api/space", async (c) => c.json(await deps.space.describe(c.get("user"))));
  app.post("/api/space/invite", async (c) => { await deps.space.invite(c.get("user"), parse(emailSchema, await bodyOf(c)).email); return c.json(await deps.space.describe(c.get("user"))); });
  app.post("/api/space/uninvite", async (c) => { await deps.space.uninvite(c.get("user"), parse(emailSchema, await bodyOf(c)).email); return c.json(await deps.space.describe(c.get("user"))); });
  app.post("/api/space/join", async (c) => { await deps.space.join(c.get("user"), parse(ownerEmailSchema, await bodyOf(c)).ownerEmail); return c.json(await deps.space.describe(c.get("user"))); });
  app.post("/api/space/leave", async (c) => { await deps.space.leave(c.get("user")); return c.json(await deps.space.describe(c.get("user"))); });
  app.post("/api/space/remove", async (c) => { await deps.space.remove(c.get("user"), parse(emailSchema, await bodyOf(c)).email); return c.json(await deps.space.describe(c.get("user"))); });

  app.get("/api/push", async (c) => c.json({ enabled: await deps.push.enabled(c.get("user")) } satisfies PushStatusResponse));
  app.get("/api/push/key", async (c) => c.json({ publicKey: await deps.push.publicKey() } satisfies PushKeyResponse));
  app.post("/api/push/subscribe", async (c) => {
    const s = parse(pushSubscribeSchema, await bodyOf(c));
    await deps.push.subscribe(c.get("user"), { endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth });
    return c.json({ enabled: true } satisfies PushStatusResponse);
  });
  app.post("/api/push/test", async (c) => c.json({ results: await deps.push.sendTest(c.get("user")) } satisfies PushTestResponse));
  app.post("/api/push/unsubscribe", async (c) => {
    await deps.push.unsubscribe(c.get("user"), parse(pushEndpointSchema, await bodyOf(c)).endpoint);
    return c.json({ enabled: await deps.push.enabled(c.get("user")) } satisfies PushStatusResponse);
  });

  app.get("/api/documents", async (c) => c.json((await deps.sync.list(c.get("user"))).map(toWire)));

  app.post("/api/sync", async (c) => {
    let body: unknown;
    try { body = await c.req.json(); } catch { throw new ServiceError(400, "invalid_json"); }
    const parsed = syncRequestSchema.safeParse(body);
    if (!parsed.success) throw new ServiceError(400, "invalid_request", parsed.error.issues[0]?.message);
    const incoming: StoredDocument[] = parsed.data.documents.map((d) => ({ kind: d.kind, key: d.key, data: d.data, updatedAt: d.updated_at }));
    const user = c.get("user");
    const { accepted, documents, shared } = await deps.sync.sync(user, incoming);
    const scope = shared?.scope ?? (await deps.sync.scopeFor(user));
    const entries = parsed.data.activity ?? [];
    // only what was really stored counts: an entry for an edit that lost to a newer one is not news
    if (shared && entries.length) await deps.activity.record(user, scope, entries).catch((e) => console.error("activity failed", e));
    if (shared) {
      // tell the others after answering, so a slow push service never slows down a save
      const job = deps.push.notifySpaceChange(user, { ...shared, entries });
      try { c.executionCtx.waitUntil(job); } catch { void job; }
    }
    const activity = await deps.activity.feed(user, scope).catch(() => []);
    return c.json({ documents: documents.map(toWire), accepted, server_time: deps.clock.now(), activity } satisfies SyncResponse);
  });

  app.get("/api/nutrition/search", async (c) => {
    const parsed = nutritionQuerySchema.safeParse(c.req.query("q") ?? "");
    if (!parsed.success) throw new ServiceError(400, "invalid_query");
    return c.json({ results: await deps.nutrition.search(parsed.data) } satisfies NutritionSearchResponse);
  });

  app.notFound((c) => c.json({ error: "not_found" }, 404));
  app.onError((err, c) => {
    if (err instanceof ServiceError) return c.json({ error: err.code }, err.status);
    console.error("unhandled", err);
    return c.json({ error: "internal" }, 500);
  });

  return app;
}
