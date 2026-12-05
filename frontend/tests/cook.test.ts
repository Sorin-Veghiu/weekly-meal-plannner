import { describe, expect, it } from "vitest";
import { CookSession } from "../src/domain/CookSession";
import { compose } from "../src/composition";
import { MemoryDocumentStore } from "../src/infrastructure/storage/MemoryDocumentStore";
import { seedBundle } from "../src/infrastructure/seed/seedBundle";
import { FakeClock } from "./helpers";

const MIN = 60_000;

describe("CookSession", () => {
  it("runs several timers at once, each on its own step", () => {
    let c = CookSession.fresh(0).start(3, 25, 0).start(5, 5, 1 * MIN);
    expect(c.active(2 * MIN).map((t) => t.step)).toEqual([5, 3]); // soonest first
    expect(c.leftMs(c.timer(3)!, 10 * MIN)).toBe(15 * MIN);
    expect(c.leftMs(c.timer(5)!, 2 * MIN)).toBe(4 * MIN);
    expect(c.finished(6 * MIN).map((t) => t.step)).toEqual([5]);
    c = c.acknowledge(5);
    expect(c.timer(5)).toBeUndefined();
    expect(c.isDone(5)).toBe(true);
    expect(c.timer(3)).toBeDefined(); // the oven keeps going
  });

  it("pauses and resumes without losing time, and starting again restarts that step only", () => {
    let c = CookSession.fresh(0).start(1, 10, 0).start(2, 10, 0);
    c = c.pause(1, 4 * MIN);
    expect(c.state(c.timer(1)!, 9 * MIN)).toBe("paused");
    expect(c.leftMs(c.timer(1)!, 9 * MIN)).toBe(6 * MIN);
    c = c.resume(1, 9 * MIN);
    expect(c.leftMs(c.timer(1)!, 10 * MIN)).toBe(5 * MIN);
    c = c.start(2, 3, 10 * MIN);
    expect(c.leftMs(c.timer(2)!, 10 * MIN)).toBe(3 * MIN);
    expect(c.leftMs(c.timer(1)!, 10 * MIN)).toBe(5 * MIN);
  });

  it("picks the next step that is still open, wrapping back to an earlier one", () => {
    let c = CookSession.fresh(0).toggleDone(4).toggleDone(5);
    expect(c.nextOpen(3, 8)).toBe(6);
    c = c.toggleDone(6).toggleDone(7);
    expect(c.nextOpen(3, 8)).toBe(0);
    for (const n of [0, 1, 2, 3]) c = c.toggleDone(n);
    expect(c.nextOpen(3, 8)).toBeNull();
  });

  it("survives a round trip, and yesterday's cook is forgotten", () => {
    const c = CookSession.fresh(0).start(3, 25, 0).toggleDone(1);
    const back = CookSession.fromJSON(c.toJSON(), 5 * MIN);
    expect(back.leftMs(back.timer(3)!, 5 * MIN)).toBe(20 * MIN);
    expect(back.isDone(1)).toBe(true);
    expect(CookSession.fromJSON(c.toJSON(), 13 * 3600_000).isUntouched).toBe(true);
  });
});

describe("CookService", () => {
  it("keeps progress per recipe on this device and starts over on request", async () => {
    const clock = new FakeClock();
    const s = await compose({ seed: seedBundle, store: new MemoryDocumentStore(), clock });
    s.cook.update("r1", (c, now) => c.start(3, 25, now).toggleDone(0));
    expect(s.cook.session("r1").timers).toHaveLength(1);
    expect(s.cook.session("r2").isUntouched).toBe(true);
    s.cook.restart("r1");
    expect(s.cook.session("r1").isUntouched).toBe(true);
  });
});

import { CookService } from "../src/application/services";
import { ChangeNotifier } from "../src/application/ChangeNotifier";
import type { CookStore, LocalSlots } from "../src/application/ports";

/** Two phones that see the same shared documents (what sync does, minus the delay). */
function twoPhones() {
  const docs = new Map<string, unknown>();
  const shared: CookStore = { read: (k) => docs.get(k), write: (k, v) => void docs.set(k, structuredClone(v)), keys: (p) => [...docs.keys()].filter((k) => k.startsWith(p)) };
  const local = (): LocalSlots => { const m = new Map<string, unknown>(); return { read: (k) => m.get(k), write: (k, v) => void m.set(k, v) }; };
  const clock = new FakeClock();
  const phone = (email: string) => new CookService(local(), shared, new ChangeNotifier(), clock, () => email);
  return { ana: phone("ana@x.com"), bob: phone("bob@x.com"), docs, clock };
}

describe("cooking together", () => {
  it("brings what is already done along, and both phones see the same steps and timers", () => {
    const { ana, bob } = twoPhones();
    ana.update("r1", (c, now, me) => c.toggleDone(0).start(3, 25, now, me));
    expect(bob.session("r1").isUntouched).toBe(true); // alone, it stays on Ana's phone
    ana.startTogether("r1");
    expect(bob.isTogether("r1")).toBe(true);
    expect(bob.session("r1").isDone(0)).toBe(true);
    expect(bob.session("r1").timer(3)?.by).toBe("ana");
  });

  it("two people ticking different steps at the same time never undo each other", () => {
    // each phone has its own copy; sync keeps the newest version of each document (last write wins, per document)
    let seq = 0;
    const store = (): CookStore & { m: Map<string, { v: unknown; at: number }> } => {
      const m = new Map<string, { v: unknown; at: number }>();
      return { m, read: (k) => m.get(k)?.v, write: (k, v) => void m.set(k, { v: structuredClone(v), at: ++seq }), keys: (p) => [...m.keys()].filter((k) => k.startsWith(p)) };
    };
    const sync = (a: ReturnType<typeof store>, b: ReturnType<typeof store>) => {
      for (const k of new Set([...a.m.keys(), ...b.m.keys()])) {
        const x = a.m.get(k), y = b.m.get(k);
        const w = !x ? y! : !y ? x : x.at >= y.at ? x : y;
        a.m.set(k, w); b.m.set(k, w);
      }
    };
    const local = (): LocalSlots => { const m = new Map<string, unknown>(); return { read: (k) => m.get(k), write: (k, v) => void m.set(k, v) }; };
    const clock = new FakeClock();
    const sa = store(), sb = store();
    const ana = new CookService(local(), sa, new ChangeNotifier(), clock, () => "ana@x.com");
    const bob = new CookService(local(), sb, new ChangeNotifier(), clock, () => "bob@x.com");
    ana.startTogether("r1");
    sync(sa, sb);
    ana.update("r1", (c) => c.toggleDone(4)); // before either phone has synced
    bob.update("r1", (c, now, me) => c.toggleDone(5).start(6, 3, now, me));
    sync(sa, sb);
    for (const p of [ana, bob]) {
      const c = p.session("r1");
      expect([c.isDone(4), c.isDone(5), c.timer(6)?.by]).toEqual([true, true, "bob"]);
    }
  });

  it("knows who started each timer, and where the other person is", () => {
    const { ana, bob } = twoPhones();
    ana.startTogether("r1");
    bob.update("r1", (c, now, me) => c.start(5, 2, now, me));
    expect(ana.session("r1").timer(5)?.by).toBe("bob");
    bob.present("r1", 5);
    expect(ana.others("r1")).toEqual([expect.objectContaining({ who: "bob", step: 5 })]);
    expect(bob.others("r1")).toEqual([]);
  });

  it("cook alone again keeps the progress; start over clears it for both", () => {
    const { ana, bob } = twoPhones();
    ana.startTogether("r1");
    bob.update("r1", (c) => c.toggleDone(2));
    ana.restart("r1");
    expect(bob.session("r1").isUntouched).toBe(true);
    bob.update("r1", (c) => c.toggleDone(1));
    bob.stopTogether("r1");
    expect(ana.isTogether("r1")).toBe(false);
    expect(bob.session("r1").isDone(1)).toBe(true);
  });
});
