import { describe, expect, it } from "vitest";
import { compose } from "../src/composition";
import type { StoredDocument, SyncGateway } from "../src/application/ports";
import { MemoryDocumentStore } from "../src/infrastructure/storage/MemoryDocumentStore";
import { seedBundle } from "../src/infrastructure/seed/seedBundle";
import { Week } from "../src/domain/Week";
import { slotOf } from "../src/domain/MealPlan";
import { FakeClock } from "./helpers";

/** One server two phones talk to (newest version of each document wins). */
class Server {
  docs = new Map<string, StoredDocument>();
  gateway(email: string): SyncGateway {
    return {
      session: async () => ({ kind: "signedIn", email, scope: "s", shared: email !== "ana@x.com" }),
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

// Saturday 5 Dec 2026, 18:30 local time
const at = (h: number, m = 0) => new Date(2026, 11, 5, h, m).getTime();

async function pair(time = at(18, 30)) {
  const server = new Server();
  const clock = new FakeClock(time);
  const ana = await compose({ seed: seedBundle, store: new MemoryDocumentStore(), gateway: server.gateway("ana@x.com"), clock });
  const bob = await compose({ seed: seedBundle, store: new MemoryDocumentStore(), gateway: server.gateway("bob@x.com"), clock });
  await ana.sync.syncNow(); await bob.sync.syncNow();
  const sync = async () => { await ana.sync.syncNow(); await bob.sync.syncNow(); await ana.sync.syncNow(); };
  return { ana, bob, sync, clock };
}

describe("which meal is next", () => {
  it("picks by time of day and rolls over to tomorrow", async () => {
    const sat = Week.of(new Date(2026, 11, 5));
    const { ana, clock } = await pair(at(8));
    expect(ana.proposals.nextMeals(3).map((m) => m.slot)).toEqual([slotOf(5, 0), slotOf(5, 1), slotOf(5, 2)]);
    clock.t = at(18, 30);
    expect(ana.proposals.nextMeals(2).map((m) => m.slot)).toEqual([slotOf(5, 2), slotOf(6, 0)]);
    clock.t = at(22);
    const [first, , third] = ana.proposals.nextMeals(3);
    expect(first!.slot).toBe(slotOf(6, 0));
    expect(third!.slot).toBe(slotOf(6, 2));
    expect(first!.week.key).toBe(sat.key);
  });

  it("rolls over into next week after Sunday dinner", async () => {
    const { ana } = await pair(new Date(2026, 11, 6, 22).getTime());
    const [m] = ana.proposals.nextMeals(1);
    expect(m!.slot).toBe(slotOf(0, 0));
    expect(m!.week.key).toBe(Week.of(new Date(2026, 11, 7)).key);
  });
});

describe("suggesting a meal", () => {
  it("the other person sees it, accepts, and it lands in the plan for both", async () => {
    const { ana, bob, sync } = await pair();
    const [dinner] = ana.proposals.nextMeals(1);
    ana.proposals.propose("r1", dinner!.week, dinner!.slot, 3);
    const title = ana.catalog.recipe("r1").title;
    expect(ana.activity.pending().map((p) => p.en)).toEqual([`Suggests ${title.en} for Saturday, dinner — OK?`]);
    await sync();
    expect(bob.proposals.waiting()).toBe(1);
    expect(ana.proposals.waiting()).toBe(0); // my own suggestion is not waiting for me
    bob.proposals.accept(bob.proposals.list()[0]!.key);
    expect(bob.activity.pending().map((p) => p.en)).toEqual([`Accepted ${title.en} for Saturday, dinner`]); // not also a bare plan change
    await sync();
    for (const p of [ana, bob]) expect(p.plan.get().entry(dinner!.slot)).toEqual({ recipeId: "r1", servings: 3 });
    expect(ana.proposals.list()[0]).toMatchObject({ status: "accepted", answeredBy: "bob", mine: true });
  });

  it("saying no leaves the plan alone; old suggestions disappear once the day has passed", async () => {
    const { ana, bob, sync, clock } = await pair();
    const [dinner] = ana.proposals.nextMeals(1);
    ana.proposals.propose("r1", dinner!.week, dinner!.slot, 2);
    await sync();
    bob.proposals.decline(bob.proposals.list()[0]!.key);
    await sync();
    expect(ana.plan.get().entry(dinner!.slot)).toBeNull();
    expect(ana.proposals.list()[0]!.status).toBe("declined");
    clock.t = at(18) + 2 * 86_400_000;
    expect(ana.proposals.list()).toEqual([]);
  });
});
