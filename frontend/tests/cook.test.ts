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
