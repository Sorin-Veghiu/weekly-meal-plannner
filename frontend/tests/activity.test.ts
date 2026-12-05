import { describe, expect, it } from "vitest";
import type { ActivityInput, ActivityWire } from "@shared/contract";
import { compose } from "../src/composition";
import type { StoredDocument, SyncGateway } from "../src/application/ports";
import { MemoryDocumentStore } from "../src/infrastructure/storage/MemoryDocumentStore";
import { seedBundle } from "../src/infrastructure/seed/seedBundle";
import { FakeClock } from "./helpers";

/** A server that only remembers what it was told, like the real one. */
class FakeServer implements SyncGateway {
  sentActivity: ActivityInput[][] = [];
  feed: ActivityWire[] = [];
  fail = false;
  async session() { return { kind: "signedIn" as const, email: "ana@x.com", scope: "s", shared: false }; }
  async exchange(_docs: StoredDocument[], activity: ActivityInput[] = []) {
    if (this.fail) throw new Error("boom");
    this.sentActivity.push(activity);
    return { docs: [], serverTime: 1, activity: this.feed };
  }
}
const app = (server = new FakeServer(), clock = new FakeClock()) => compose({ seed: seedBundle, store: new MemoryDocumentStore(), gateway: server, clock }).then((s) => ({ s, server, clock }));
const texts = (s: Awaited<ReturnType<typeof app>>["s"], lang: "ro" | "en") => s.activity.pending().map((p) => p[lang]);

describe("describing what a person changed", () => {
  it("says which day and meal got which recipe, in both languages, and links to the plan", async () => {
    const { s } = await app();
    const title = s.catalog.recipe("r1").title;
    s.plan.assign(1 * 3 + 2, "r1", 2); // Tuesday dinner
    expect(texts(s, "en")).toEqual([`Tuesday, dinner: ${title.en}`]);
    expect(texts(s, "ro")).toEqual([`Marți, cină: ${title.ro}`]);
    expect(s.activity.pending()[0]!.url).toBe("/#/plan");
  });

  it("says when a meal was removed or its servings changed", async () => {
    const { s } = await app();
    const title = s.catalog.recipe("r1").title.en;
    s.plan.assign(0, "r1", 2);
    s.plan.setServings(0, 4);
    expect(texts(s, "en")).toEqual([`Monday, breakfast: ${title} (4 servings)`]); // same slot: the later change replaces the earlier
    s.plan.clearSlot(0);
    expect(texts(s, "en")).toEqual([`Monday, breakfast: removed ${title}`]);
  });

  it("sums up shopping ticks into one entry, and says nothing for ticking then unticking", async () => {
    const { s } = await app();
    s.plan.assign(2, "r1", 2);
    const keys = s.shopping.lines("en").slice(0, 3).map((l) => l.key);
    keys.forEach((k) => s.plan.toggleChecked(k));
    expect(texts(s, "en").filter((x) => x.startsWith("Shopping"))).toEqual(["Shopping list: 3 items ticked off"]);
    expect(texts(s, "ro").filter((x) => x.startsWith("Lista"))).toEqual(["Lista de cumpărături: 3 articole bifate"]);
    keys.forEach((k) => s.plan.toggleChecked(k));
    expect(texts(s, "en").filter((x) => x.startsWith("Shopping"))).toEqual([]);
  });

  it("names an extra item added to the shopping list", async () => {
    const { s } = await app();
    s.plan.addExtra("oat milk", "1 l");
    expect(texts(s, "en")).toContain("Shopping list: added “oat milk”");
  });

  it("names the recipe and what part of it was edited", async () => {
    const { s } = await app();
    const title = s.catalog.recipe("r1").title.en;
    const v = s.variants.get("r1");
    s.variants.update("r1", () => v.withServings(4));
    expect(texts(s, "en")).toEqual([`${title}: changed the servings`]);
    expect(s.activity.pending().find((p) => p.en.includes(title))!.url).toBe("/#/recipe/r1");
  });

  it("names an ingredient that was changed or merged", async () => {
    const { s } = await app();
    const g = s.catalog.item("garlic");
    s.ingredients.update("garlic", { ro: "usturoi", en: "garlic cloves", aisle: g.aisle, shelf: g.shelf });
    expect(texts(s, "en")).toEqual(["Ingredient: changed garlic cloves"]);
  });

  it("does not describe private preferences or the sync bookkeeping", async () => {
    const { s } = await app();
    s.prefs.update((p) => p.withLang("en"));
    expect(s.activity.pending()).toEqual([]);
  });
});

describe("telling the server and reading the history back", () => {
  it("sends what changed with the next sync, once, and keeps it if the sync fails", async () => {
    const { s, server } = await app();
    s.plan.assign(0, "r1", 2);
    server.fail = true;
    await s.sync.syncNow();
    expect(s.activity.pending()).toHaveLength(1);
    server.fail = false;
    await s.sync.syncNow();
    expect(server.sentActivity.at(-1)).toHaveLength(1);
    expect(s.activity.pending()).toEqual([]);
    await s.sync.syncNow();
    expect(server.sentActivity.at(-1)).toEqual([]);
  });

  it("counts only the other person's new changes as unread, and clears the count when seen", async () => {
    const { s, server } = await app();
    const e = (id: string, at: number, mine: boolean): ActivityWire => ({ id, at, ro: id, en: id, url: "/#/plan", by: "bob", mine });
    server.feed = [e("old", 100, false)];
    await s.sync.syncNow();
    expect(s.activity.unread()).toBe(0); // first time: history, not news
    server.feed = [e("new", 300, false), e("mine", 200, true), e("old", 100, false)];
    await s.sync.syncNow();
    expect(s.activity.unread()).toBe(1);
    s.activity.markSeen();
    expect(s.activity.unread()).toBe(0);
    expect(s.activity.entries().map((x) => x.id)).toEqual(["new", "mine", "old"]);
  });

  it("forgets the history when the device is wiped", async () => {
    const { s, server } = await app();
    server.feed = [{ id: "a", at: 1, ro: "a", en: "a", url: "/#/plan", by: "bob", mine: false }];
    await s.sync.syncNow();
    await s.sync.discardLocalData();
    expect(s.activity.entries()).toEqual([]);
  });
});

describe("cooking together in the history", () => {
  it("announces starting to cook together, not each ticked step", async () => {
    const { s } = await app();
    s.cook.startTogether("r1");
    s.cook.update("r1", (c) => c.toggleDone(2));
    const title = s.catalog.recipe("r1").title.en;
    expect(texts(s, "en")).toEqual([`Cooking ${title} now — open to cook together`]);
    expect(s.activity.pending()[0]!.url).toBe("/#/cook/r1");
  });
});
