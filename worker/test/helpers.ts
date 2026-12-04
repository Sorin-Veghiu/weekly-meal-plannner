import { createApp } from "../src/http/app";
import type { Authenticator, NutritionLookup } from "../src/ports";
import { D1DocumentRepository } from "../src/repositories/D1DocumentRepository";
import { D1UserRepository } from "../src/repositories/D1UserRepository";
import { SyncService } from "../src/services/SyncService";
import { createD1 } from "./sqliteD1";

export class FakeClock { constructor(public t = 1_000_000) {} now() { return this.t; } }

/** Believes the X-Test-User header. */
export const headerAuth: Authenticator = {
  async authenticate(req) { const e = req.headers.get("X-Test-User"); return e ? { email: e } : null; }
};

export const noNutrition: NutritionLookup = { async search() { return []; } };

export function setup(clock = new FakeClock(), nutrition: NutritionLookup = noNutrition) {
  const db = createD1();
  const sync = new SyncService(new D1UserRepository(db), new D1DocumentRepository(db), clock);
  const app = createApp({ authenticator: () => headerAuth, sync, nutrition, clock });
  type Reply = Omit<Response, "json"> & { json(): Promise<any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const call = (path: string, init: { user?: string; method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<Reply> =>
    Promise.resolve(app.request(path, {
      method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
      headers: { ...(init.user ? { "X-Test-User": init.user } : {}), ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}), ...init.headers },
      body: init.body === undefined ? undefined : JSON.stringify(init.body)
    }));
  return { db, sync, app, call, clock };
}

export const doc = (key: string, updated_at: number, data: Record<string, unknown> = { v: updated_at }, kind = "variant") => ({ kind, key, data, updated_at });
