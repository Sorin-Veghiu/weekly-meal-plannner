import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { OfflineError, SignedOutError, type PersistentDocumentStore, type Session, type StoredDocument, type SyncGateway } from "../src/application/ports";
import { compose } from "../src/composition";
import { IndexedDbDocumentStore } from "../src/infrastructure/storage/IndexedDbDocumentStore";
import { MemoryDocumentStore } from "../src/infrastructure/storage/MemoryDocumentStore";
import { seedBundle } from "../src/infrastructure/seed/seedBundle";
import { FakeClock } from "./helpers";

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
    expect(server.docsOf("ana@x.com").has("plan/week")).toBe(true);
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
    expect(server.docsOf("ana@x.com").has("plan/week")).toBe(true); // Ana's server copy is untouched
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
    expect(server.docsOf("ana@x.com").has("plan/week")).toBe(true);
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
    expect(server.docsOf("ana@x.com").has("plan/week")).toBe(true); // it is safe on the server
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
