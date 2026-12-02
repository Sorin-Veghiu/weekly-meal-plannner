import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import type { PersistentDocumentStore, StoredDocument, SyncGateway } from "../src/application/ports";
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

/** A fake server with last-write-wins semantics, like the FastAPI backend. */
class FakeServer implements SyncGateway {
  docs = new Map<string, StoredDocument>();
  calls = 0;
  async exchange(_url: string, token: string, incoming: StoredDocument[]) {
    this.calls++;
    if (token !== "secret") throw new Error("unauthorized");
    for (const d of incoming) {
      const k = `${d.kind}/${d.key}`;
      if ((this.docs.get(k)?.updatedAt ?? -1) < d.updatedAt) this.docs.set(k, structuredClone(d));
    }
    return { docs: [...this.docs.values()].map((d) => structuredClone(d)), serverTime: 0 };
  }
}

describe("SyncService", () => {
  it("is off until configured and never sends the token/local docs", async () => {
    const server = new FakeServer();
    const a = await compose({ seed: seedBundle, store: new MemoryDocumentStore(), gateway: server });
    await a.sync.syncNow();
    expect(server.calls).toBe(0);
    expect(a.sync.getState().status).toBe("off");
    a.sync.configure("http://x", "secret");
    await a.sync.syncNow();
    expect(server.calls).toBe(1);
    expect([...server.docs.keys()].some((k) => k.startsWith("local/"))).toBe(false);
  });

  it("propagates edits between two devices, newest wins", async () => {
    const server = new FakeServer();
    const clockA = new FakeClock(1000), clockB = new FakeClock(1000);
    const phone = await compose({ seed: seedBundle, store: new MemoryDocumentStore(), gateway: server, clock: clockA });
    const laptop = await compose({ seed: seedBundle, store: new MemoryDocumentStore(), gateway: server, clock: clockB });
    phone.sync.configure("http://x", "secret");
    laptop.sync.configure("http://x", "secret");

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

  it("reports errors without breaking the app", async () => {
    const a = await compose({ seed: seedBundle, store: new MemoryDocumentStore(), gateway: new FakeServer() });
    a.sync.configure("http://x", "wrong");
    await a.sync.syncNow();
    expect(a.sync.getState()).toEqual({ status: "error", message: "unauthorized" });
    a.plan.assign(0, "r1", 2);
    expect(a.plan.get().filledCount).toBe(1);
  });
});

describe("BackupService", () => {
  it("exports and imports everything except device-only settings", async () => {
    const a = await compose({ seed: seedBundle, store: new MemoryDocumentStore() });
    a.variants.update("r5", (v) => v.withServings(4));
    a.sync.configure("http://x", "secret");
    const json = a.backup.export();
    expect(json).not.toContain("secret");

    const b = await compose({ seed: seedBundle, store: new MemoryDocumentStore() });
    await b.backup.import(json);
    expect(b.variants.get("r5").servings).toBe(4);
    await expect(b.backup.import("{\"foo\":1}")).rejects.toThrow();
  });
});
