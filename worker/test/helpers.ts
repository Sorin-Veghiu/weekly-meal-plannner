import { createApp } from "../src/http/app";
import type { Authenticator, NutritionLookup } from "../src/ports";
import { D1DocumentRepository } from "../src/repositories/D1DocumentRepository";
import { D1UserRepository } from "../src/repositories/D1UserRepository";
import { D1SpaceRepository } from "../src/repositories/D1SpaceRepository";
import { D1PushRepository } from "../src/repositories/D1PushRepository";
import { PushService } from "../src/services/PushService";
import type { PushMessage, PushSender, PushSubscriptionRow } from "../src/ports";
import { SpaceService } from "../src/services/SpaceService";
import { D1ActivityRepository } from "../src/repositories/D1ActivityRepository";
import { ActivityService } from "../src/services/ActivityService";
import { SyncService } from "../src/services/SyncService";
import { createD1 } from "./sqliteD1";

export class FakeClock { constructor(public t = 1_000_000) {} now() { return this.t; } }

/** Believes the X-Test-User header. */
export const headerAuth: Authenticator = {
  async authenticate(req) { const e = req.headers.get("X-Test-User"); return e ? { email: e } : null; }
};

export const noNutrition: NutritionLookup = { async search() { return []; } };

/** Remembers what would have been sent, and answers like a push service would. */
export class FakePushSender implements PushSender {
  sent: { to: PushSubscriptionRow; message: PushMessage }[] = [];
  outcome: "sent" | "gone" | "failed" = "sent";
  async send(to: PushSubscriptionRow, message: PushMessage) { this.sent.push({ to, message }); return { outcome: this.outcome, status: this.outcome === "sent" ? 201 : this.outcome === "gone" ? 410 : 500, detail: "" }; }
  async publicKey() { return "BFAKEPUBLICKEY"; }
}

export function setup(clock = new FakeClock(), nutrition: NutritionLookup = noNutrition) {
  const db = createD1();
  const users = new D1UserRepository(db);
  const spaces = new D1SpaceRepository(db);
  const space = new SpaceService(users, spaces, clock);
  const pushSender = new FakePushSender();
  const push = new PushService(users, spaces, new D1PushRepository(db), pushSender, clock);
  const sync = new SyncService(users, new D1DocumentRepository(db), clock, (u) => space.scopeOf(u));
  const app = createApp({ authenticator: () => headerAuth, sync, space, push, activity: new ActivityService(new D1ActivityRepository(db), clock), nutrition, clock });
  type Reply = Omit<Response, "json"> & { json(): Promise<any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const call = (path: string, init: { user?: string; method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<Reply> =>
    Promise.resolve(app.request(path, {
      method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
      headers: { ...(init.user ? { "X-Test-User": init.user } : {}), ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}), ...init.headers },
      body: init.body === undefined ? undefined : JSON.stringify(init.body)
    }));
  return { db, sync, space, app, call, clock, push, pushSender };
}

export const doc = (key: string, updated_at: number, data: Record<string, unknown> = { v: updated_at }, kind = "variant") => ({ kind, key, data, updated_at });
