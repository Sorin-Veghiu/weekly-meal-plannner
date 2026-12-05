import { describe, expect, it } from "vitest";
import { compose } from "../src/composition";
import type { StoredDocument, SyncGateway } from "../src/application/ports";
import { MemoryDocumentStore } from "../src/infrastructure/storage/MemoryDocumentStore";
import { seedBundle } from "../src/infrastructure/seed/seedBundle";
import { SensitivityTagger } from "../src/domain/Sensitivity";
import { catalog, FakeClock } from "./helpers";

class Server {
  docs = new Map<string, StoredDocument>();
  gateway(email: string): SyncGateway {
    return {
      session: async () => ({ kind: "signedIn", email, scope: "s", shared: true }),
      exchange: async (incoming) => {
        for (const d of incoming) {
          if (d.kind === "prefs") continue;
          const k = `${d.kind}/${d.key}`;
          if ((this.docs.get(k)?.updatedAt ?? -1) < d.updatedAt) this.docs.set(k, structuredClone(d));
        }
        return { docs: [...this.docs.values()].map((d) => structuredClone(d)), serverTime: 0 };
      }
    };
  }
}

async function pair() {
  const server = new Server();
  const clock = new FakeClock(new Date(2026, 11, 5, 18).getTime());
  const ana = await compose({ seed: seedBundle, store: new MemoryDocumentStore(), gateway: server.gateway("ana@x.com"), clock });
  const bob = await compose({ seed: seedBundle, store: new MemoryDocumentStore(), gateway: server.gateway("bob@x.com"), clock });
  const sync = async () => { await ana.sync.syncNow(); await bob.sync.syncNow(); await ana.sync.syncNow(); };
  await sync();
  return { ana, bob, sync, clock };
}

describe("Favourites", () => {
  it("are per person, and the shared list joins everyone's", async () => {
    const { ana, bob, sync, clock } = await pair();
    const seeded = ana.favourites.mine();
    expect(ana.favourites.isMine("r2")).toBe(seeded.has("r2"));
    if (ana.favourites.isMine("r2")) ana.favourites.toggle("r2");
    clock.tick(1000);
    expect(ana.favourites.toggle("r2")).toBe(true);
    for (const id of bob.favourites.mine()) if (id !== "r5") bob.favourites.toggle(id);
    if (!bob.favourites.isMine("r5")) bob.favourites.toggle("r5");
    await sync();
    expect(bob.favourites.isMine("r2")).toBe(false);
    expect(ana.favourites.isMine("r5")).toBe(seeded.has("r5"));
    const common = bob.favourites.sets().common;
    expect(common.has("r2") && common.has("r5")).toBe(true);
    expect(bob.favourites.likedBy().get("r2")).toEqual(["ana"]);
  });

  it("do not show up in the activity history", async () => {
    const { ana } = await pair();
    expect(ana.activity.pending()).toEqual([]);
    ana.favourites.toggle("r3");
    await new Promise((r) => setTimeout(r, 20));
    expect(ana.activity.pending()).toEqual([]);
  });
});

describe("SensitivityTagger", () => {
  const tagger = new SensitivityTagger(catalog);
  it("knows reflux triggers and intolerances of built-in ingredients", () => {
    expect(tagger.of("lime")).toContain("citrus");
    expect(tagger.of("butter")).toEqual(["lactose"]);
    expect(tagger.of("eggs")).toEqual(["egg"]);
    expect(tagger.of("couscous")).toEqual(["gluten"]);
    expect(tagger.of("chicken_breast")).toEqual([]);
    expect(tagger.of("no_such_item")).toEqual([]);
  });

  it("every item it names exists in the catalog", () => {
    for (const id of ["butter", "greek_yogurt", "light_feta", "eggs", "couscous", "wholegrain_bread"]) expect(catalog.hasItem(id)).toBe(true);
  });
});

describe("Cook mode", () => {
  it("finishing a meal starts the next cook from the first step", async () => {
    const { ana } = await pair();
    ana.cook.update("r1", (s) => s.toggleDone(0).toggleDone(1));
    expect(ana.cook.session("r1").doneCount).toBe(2);
    ana.cook.finish("r1");
    expect(ana.cook.session("r1").isUntouched).toBe(true);
  });
});
