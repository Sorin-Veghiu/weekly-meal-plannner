import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { OfflineError, SignedOutError, type PersistentDocumentStore, type Session, type StoredDocument, type SyncGateway } from "../src/application/ports";
import { compose } from "../src/composition";
import { IndexedDbDocumentStore } from "../src/infrastructure/storage/IndexedDbDocumentStore";
import { MemoryDocumentStore } from "../src/infrastructure/storage/MemoryDocumentStore";
import { seedBundle } from "../src/infrastructure/seed/seedBundle";
import { FakeClock } from "./helpers";

/** Plans are stored one document per calendar week ("plan/w2026-W49"); which week depends on the clock. */
const hasPlanDoc = (docs: Map<string, unknown>) => [...docs.keys()].some((k) => k.startsWith("plan/w"));

let dbn = 0;
const stores: [string, () => Promise<PersistentDocumentStore>][] = [
  ["MemoryDocumentStore", async () => new MemoryDocumentStore()],
  ["IndexedDbDocumentStore", () => IndexedDbDocumentStore.open(`test-${++dbn}`)]
];

// Liskov: every store implementation must pass the same contract.
describe.each(stores)("%s contract", (_, make) => {
  const doc = (key: string, t: number): StoredDocument => ({ kind: "variant", key, data: { recipeId: key, n: t }, updatedAt: t });

  it("saves, overwrites by kind+key, loads and clears", async () => {
    const s = await make();
    await s.save(doc("r1", 1));
    await s.save(doc("r1", 2));
    await s.saveMany([doc("r2", 3), { ...doc("r1", 4), kind: "plan" }]);
    const all = await s.loadAll();
    expect(all).toHaveLength(3);
    expect(all.find((d) => d.kind === "variant" && d.key === "r1")!.updatedAt).toBe(2);
    await s.clear();
    expect(await s.loadAll()).toEqual([]);
  });
});

describe("persistence through the composed app", () => {
  it("survives a restart", async () => {
    const store = await IndexedDbDocumentStore.open("restart-test");
    const a = await compose({ seed: seedBundle, store });
    a.variants.update("r1", (v) => v.withProtein("turkey_breast"));
    a.plan.assign(2, "r1", 3);
    a.prefs.update((p) => p.withLang("en"));
    await new Promise((r) => setTimeout(r, 20));

    const b = await compose({ seed: seedBundle, store: await IndexedDbDocumentStore.open("restart-test") });
    expect(b.variants.get("r1").protein).toBe("turkey_breast");
    expect(b.plan.get().entry(2)).toEqual({ recipeId: "r1", servings: 3 });
    expect(b.prefs.get().lang).toBe("en");
    expect(b.shopping.lines("en").some((l) => l.key === "turkey_breast")).toBe(true);
  });
});

/** A fake server with last-write-wins semantics and one document store per signed-in person. */
class FakeServer implements SyncGateway {
  accounts = new Map<string, Map<string, StoredDocument>>();
  calls = 0;
  /** who the browser is signed in as; null = signed out; "offline" = unreachable; "static" = no server at all */
  who: string | null | "offline" | "static" = "ana@x.com";
  async session(): Promise<Session> {
    if (this.who === "offline") throw new OfflineError();
    if (this.who === "static") return { kind: "unavailable" };
    return this.who ? { kind: "signedIn", email: this.who } : { kind: "signedOut" };
  }
  docsOf(email: string) { return this.accounts.get(email) ?? this.accounts.set(email, new Map()).get(email)!; }
  async exchange(incoming: StoredDocument[]) {
    this.calls++;
    if (!this.who || this.who === "offline" || this.who === "static") throw new SignedOutError();
    const docs = this.docsOf(this.who);
    for (const d of incoming) {
      const k = `${d.kind}/${d.key}`;
      if ((docs.get(k)?.updatedAt ?? -1) < d.updatedAt) docs.set(k, structuredClone(d));
    }
    return { docs: [...docs.values()].map((d) => structuredClone(d)), serverTime: 0 };
  }
}

const open = (server: FakeServer, clock?: FakeClock, store = new MemoryDocumentStore()) =>
  compose({ seed: seedBundle, store, gateway: server, clock });

describe("SyncService", () => {
  it("stays local-only when there is no server, and stops asking", async () => {
    const server = new FakeServer();
    server.who = "static";
    const a = await open(server);
    await a.sync.syncNow();
    await a.sync.syncNow();
    expect(server.calls).toBe(0);
    expect(a.sync.getState().status).toBe("off");
  });

  it("uploads for the signed-in person, never sends device-only documents", async () => {
    const server = new FakeServer();
    const a = await open(server);
    a.plan.assign(0, "r1", 2);
    await a.sync.syncNow();
    expect(a.sync.getState()).toMatchObject({ status: "idle", email: "ana@x.com" });
    expect([...server.docsOf("ana@x.com").keys()].some((k) => k.startsWith("local/"))).toBe(false);
    expect(hasPlanDoc(server.docsOf("ana@x.com"))).toBe(true);
  });

  it("propagates edits between two devices, newest wins", async () => {
    const server = new FakeServer();
    const clockA = new FakeClock(1000), clockB = new FakeClock(1000);
    const phone = await open(server, clockA);
    const laptop = await open(server, clockB);

    phone.variants.update("r2", (v) => v.withProtein("turkey_breast"));
    await phone.sync.syncNow();
    await laptop.sync.syncNow();
    expect(laptop.variants.get("r2").protein).toBe("turkey_breast");

    clockB.t = 5000;
    laptop.variants.update("r2", (v) => v.withProtein("chicken_breast"));
    clockA.t = 3000;
    phone.variants.update("r2", (v) => v.withProtein("chicken_thigh")); // older edit
    await laptop.sync.syncNow();
    await phone.sync.syncNow();
    expect(phone.variants.get("r2").protein).toBe("chicken_breast");
  });

  it("keeps two people's data apart on the server", async () => {
    const server = new FakeServer();
    const ana = await open(server);
    ana.plan.assign(0, "r1", 2);
    await ana.sync.syncNow();
    server.who = "bob@x.com";
    const bob = await open(server);
    await bob.sync.syncNow();
    expect(bob.plan.get().filledCount).toBe(0);
  });

  it("drops the previous person's local data when someone else signs in on the same browser", async () => {
    const server = new FakeServer();
    const store = new MemoryDocumentStore();
    const a = await open(server, undefined, store);
    a.plan.assign(0, "r1", 2);
    await a.sync.syncNow();
    await new Promise((r) => setTimeout(r, 10));

    server.who = "bob@x.com";
    const b = await open(server, undefined, store); // same browser storage, different person
    expect(b.plan.get().filledCount).toBe(1);        // still there until the first sync
    await b.sync.syncNow();
    expect(b.plan.get().filledCount).toBe(0);
    expect(b.sync.getState()).toMatchObject({ status: "idle", email: "bob@x.com" });
    expect(hasPlanDoc(server.docsOf("ana@x.com"))).toBe(true); // Ana's server copy is untouched
  });

  it("adopts offline work done before the first sign-in", async () => {
    const server = new FakeServer();
    server.who = null;
    const a = await open(server);
    a.plan.assign(1, "r3", 2);
    await a.sync.syncNow();
    expect(a.sync.getState().status).toBe("signedOut");
    server.who = "ana@x.com";
    await a.sync.syncNow();
    expect(hasPlanDoc(server.docsOf("ana@x.com"))).toBe(true);
  });

  it("reports signed-out and offline without breaking the app", async () => {
    const server = new FakeServer();
    const a = await open(server);
    await a.sync.syncNow();
    server.who = null;
    await a.sync.syncNow();
    expect(a.sync.getState()).toEqual({ status: "signedOut" });
    server.who = "offline";
    await a.sync.syncNow();
    expect(a.sync.getState()).toEqual({ status: "offline", email: "ana@x.com" });
    a.plan.assign(0, "r1", 2);
    expect(a.plan.get().filledCount).toBe(1);
  });

  it("sign-out wipes the local copy only after the upload is confirmed", async () => {
    const server = new FakeServer();
    const a = await open(server);
    a.plan.assign(0, "r1", 2);
    server.who = "offline";
    expect(await a.sync.signOutAndWipe()).toBe("unsynced");
    expect(a.plan.get().filledCount).toBe(1); // nothing lost

    server.who = "ana@x.com";
    expect(await a.sync.signOutAndWipe()).toBe("ok");
    expect(a.plan.get().filledCount).toBe(0);
    expect(hasPlanDoc(server.docsOf("ana@x.com"))).toBe(true); // it is safe on the server
  });
});

describe("BackupService", () => {
  it("exports and imports everything except device-only settings", async () => {
    const a = await compose({ seed: seedBundle, store: new MemoryDocumentStore() });
    a.variants.update("r5", (v) => v.withServings(4));
    const json = a.backup.export();
    expect(json).not.toContain("local");

    const b = await compose({ seed: seedBundle, store: new MemoryDocumentStore() });
    await b.backup.import(json);
    expect(b.variants.get("r5").servings).toBe(4);
    await expect(b.backup.import("{\"foo\":1}")).rejects.toThrow();
  });
});

describe("calendar weeks and shopping edits through the composed app", () => {
  it("keeps one plan per week, starts empty, and moves the old undated plan into the current week", async () => {
    const server = new FakeServer();
    const a = await open(server);
    a.plan.assign(0, "r1", 2);
    a.plan.shift(1);
    expect(a.plan.get().filledCount).toBe(0);
    a.plan.assign(1, "r2", 3);
    a.plan.shift(-1);
    expect(a.plan.get().entry(0)!.recipeId).toBe("r1");
    expect(a.plan.get().entry(1)).toBeNull();
    expect(a.plan.isThisWeek()).toBe(true);
    a.plan.shift(2);
    a.plan.goToThisWeek();
    expect(a.plan.isThisWeek()).toBe(true);

    const store = new MemoryDocumentStore();
    await store.save({ kind: "plan", key: "week", data: { entries: [{ recipeId: "r1", servings: 2 }, null, null, null, null, null, null], checked: {} }, updatedAt: 5 });
    const old = await open(new FakeServer(), undefined, store);
    expect(old.plan.get().entry(2)!.recipeId).toBe("r1"); // dinner slot of Monday
    old.plan.shift(1);
    expect(old.plan.get().filledCount).toBe(0);
  });

  it("applies removals, typed quantities and extra items to the shopping list, per week", async () => {
    const app = await open(new FakeServer());
    app.plan.assign(2, "r1", 2);
    const base = app.shopping.lines("en");
    const first = base[0];
    app.plan.setQuantity(first.key, "a lot");
    app.plan.hideItem(base[1].key);
    app.plan.addExtra("Birthday candles", "1 pack");
    const edited = app.shopping.lines("en");
    expect(edited.find((l) => l.key === first.key)!.quantities).toEqual(["a lot"]);
    expect(edited.some((l) => l.key === base[1].key)).toBe(false);
    const extra = edited.find((l) => l.extra)!;
    expect(extra.name).toBe("Birthday candles");
    app.plan.toggleChecked(extra.key);
    expect(app.plan.get().isChecked(extra.key)).toBe(true);
    app.plan.removeExtra(extra.key.slice("extra:".length));
    app.plan.restoreHidden();
    app.plan.setQuantity(first.key, "");
    expect(app.shopping.lines("en")).toEqual(base);
    app.plan.shift(1);
    expect(app.shopping.lines("en")).toEqual([]);
  });
});

/** A server that knows about shared spaces: plans, recipes and recipe edits live with the space owner, preferences with the person. */
class SharingServer {
  private readonly store = new Map<string, Map<string, StoredDocument>>();
  /** member -> owner */
  readonly memberOf = new Map<string, string>();
  scope(email: string) { return this.memberOf.get(email) ?? email; }
  docsOf(email: string) { return this.store.get(email) ?? this.store.set(email, new Map()).get(email)!; }
  private isShared(d: StoredDocument) { return d.kind !== "prefs"; }
  as(email: string): SyncGateway {
    return {
      session: async () => ({ kind: "signedIn", email, scope: this.scope(email), shared: this.scope(email) !== email }),
      exchange: async (incoming) => {
        const split = this.scope(email) !== email;
        for (const d of incoming) {
          const home = split && this.isShared(d) ? this.docsOf(this.scope(email)) : this.docsOf(email);
          const k = `${d.kind}/${d.key}`;
          if ((home.get(k)?.updatedAt ?? -1) < d.updatedAt) home.set(k, structuredClone(d));
        }
        const own = [...this.docsOf(email).values()].filter((d) => !split || !this.isShared(d));
        const shared = split ? [...this.docsOf(this.scope(email)).values()].filter((d) => this.isShared(d)) : [];
        return { docs: [...own, ...shared].map((d) => structuredClone(d)), serverTime: 0 };
      }
    };
  }
}

describe("joining and leaving a shared space", () => {
  const person = (server: SharingServer, email: string, store = new MemoryDocumentStore()) =>
    compose({ seed: seedBundle, store, gateway: server.as(email), clock: new FakeClock(Date.now()) });

  it("replaces the joiner's old plans with the space's, keeps their preferences, and leaves the owner's data alone", async () => {
    const server = new SharingServer();
    const ana = await person(server, "ana@x.com");
    ana.plan.assign(0, "r1", 2);
    await ana.sync.syncNow();

    const bob = await person(server, "bob@x.com");
    bob.plan.assign(5, "r2", 4);          // Bob's own, older plan
    bob.prefs.update((p) => p.withLang("en"));
    await bob.sync.syncNow();
    expect(bob.plan.get().entry(5)!.recipeId).toBe("r2");

    server.memberOf.set("bob@x.com", "ana@x.com"); // Bob accepts Ana's invitation
    await bob.sync.syncNow();
    expect(bob.plan.get().entry(0)!.recipeId).toBe("r1");   // Ana's plan
    expect(bob.plan.get().entry(5)).toBeNull();               // his own did not overwrite hers, and is out of sight
    expect(bob.prefs.get().lang).toBe("en");                  // preferences stay his
    expect(server.docsOf("ana@x.com").size).toBeGreaterThan(0);

    await ana.sync.syncNow();
    expect(ana.plan.get().entry(5)).toBeNull();               // Bob's old plan never reached Ana
    expect(ana.plan.get().entry(0)!.recipeId).toBe("r1");
  });

  it("shows each person's changes to the other", async () => {
    const server = new SharingServer();
    server.memberOf.set("bob@x.com", "ana@x.com");
    const ana = await person(server, "ana@x.com");
    const bob = await person(server, "bob@x.com");
    await ana.sync.syncNow(); await bob.sync.syncNow();
    ana.plan.assign(1, "r3", 2);
    ana.plan.addExtra("Milk", "2 l");
    await ana.sync.syncNow(); await bob.sync.syncNow();
    expect(bob.plan.get().entry(1)!.recipeId).toBe("r3");
    expect(bob.plan.get().extras.map((e) => e.name)).toEqual(["Milk"]);
  });

  it("does not push a new device's older local plans into a space the person already belongs to", async () => {
    const server = new SharingServer();
    server.memberOf.set("bob@x.com", "ana@x.com");
    const ana = await person(server, "ana@x.com");
    ana.plan.assign(0, "r1", 2);
    await ana.sync.syncNow();

    // a device that has local data from before sharing existed (no scope remembered) and signs in for the first time
    const store = new MemoryDocumentStore();
    const offline = await compose({ seed: seedBundle, store, gateway: { session: async () => { throw new OfflineError(); }, exchange: async () => { throw new OfflineError(); } } });
    offline.plan.assign(5, "r2", 4);
    await new Promise((r) => setTimeout(r, 10));
    const bob = await person(server, "bob@x.com", store);
    await bob.sync.syncNow();
    expect(bob.plan.get().entry(5)).toBeNull();
    expect([...server.docsOf("ana@x.com").keys()].filter((k) => k.startsWith("plan/"))).toHaveLength(1); // only Ana's week
  });

  it("returns to the person's own data after leaving, and drops the shared copy from the device", async () => {
    const server = new SharingServer();
    const bob = await person(server, "bob@x.com");
    bob.plan.assign(5, "r2", 4);
    await bob.sync.syncNow();

    server.memberOf.set("bob@x.com", "ana@x.com");
    await bob.sync.syncNow();
    expect(bob.plan.get().entry(5)).toBeNull();
    server.memberOf.delete("bob@x.com"); // he leaves, or Ana removes him
    await bob.sync.syncNow();
    expect(bob.plan.get().entry(5)!.recipeId).toBe("r2");
  });
});
