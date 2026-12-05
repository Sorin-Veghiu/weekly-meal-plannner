import { describe, expect, it } from "vitest";
import { doc, setup } from "./helpers";

const ANA = "ana@x.com", BOB = "bob@x.com";
const PHONE = { endpoint: "https://web.push.apple.com/phone-b", keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } };
const settle = () => new Promise((r) => setTimeout(r, 20));
const entry = (id: string, ro: string, en: string, url = "/#/plan") => ({ id, at: 500_000, ro, en, url });

async function pair() {
  const t = setup();
  await t.call("/api/space/invite", { user: ANA, body: { email: BOB } });
  await t.call("/api/space/join", { user: BOB, body: { ownerEmail: ANA } });
  await t.call("/api/push/subscribe", { user: BOB, body: PHONE });
  return t;
}
const plan = (v: number) => doc("w2026-W50", 10 + v, { v }, "plan");

describe("what changed", () => {
  it("puts what changed in the notification, in the reader's language, and links to the place", async () => {
    const t = await pair();
    await t.call("/api/sync", { user: BOB, body: { documents: [doc("user", 1, { lang: "en" }, "prefs")] } });
    await t.call("/api/sync", { user: ANA, body: { documents: [plan(1)], activity: [entry("aaaaaaaa1", "Marți, cină: Pui la tigaie", "Tuesday, dinner: Pan chicken")] } });
    await settle();
    const m = t.pushSender.sent[0]!.message;
    expect(m.body).toBe("ana: Tuesday, dinner: Pan chicken");
    expect(m.url).toBe("/#/plan");
  });

  it("sums up several changes and opens the history", async () => {
    const t = await pair();
    const many = ["aaaaaaaa1", "aaaaaaaa2", "aaaaaaaa3"].map((id, i) => entry(id, `ro ${i}`, `en ${i}`));
    await t.call("/api/sync", { user: ANA, body: { documents: [plan(1)], activity: many } });
    await settle();
    const m = t.pushSender.sent[0]!.message;
    expect(m.body).toBe("ana: ro 0 (+2)");
    expect(m.url).toBe("/#/activity");
  });

  it("gives both people the history, marking which entries are their own", async () => {
    const t = await pair();
    await t.call("/api/sync", { user: ANA, body: { documents: [plan(1)], activity: [entry("aaaaaaaa1", "a", "a")] } });
    const res = await (await t.call("/api/sync", { user: BOB, body: { documents: [] } })).json();
    expect(res.activity).toEqual([expect.objectContaining({ id: "aaaaaaaa1", by: "ana", mine: false, en: "a" })]);
    const mine = await (await t.call("/api/sync", { user: ANA, body: { documents: [] } })).json();
    expect(mine.activity[0].mine).toBe(true);
  });

  it("keeps an entry once even if the app sends it again, and never shows it to people outside the space", async () => {
    const t = await pair();
    const body = { documents: [plan(1)], activity: [entry("aaaaaaaa1", "a", "a")] };
    await t.call("/api/sync", { user: ANA, body });
    await t.call("/api/sync", { user: ANA, body: { documents: [plan(2)], activity: body.activity } });
    expect((await (await t.call("/api/sync", { user: ANA, body: { documents: [] } })).json()).activity).toHaveLength(1);
    expect((await (await t.call("/api/sync", { user: "eve@x.com", body: { documents: [] } })).json()).activity).toEqual([]);
  });

  it("drops text that could send someone outside the app (keeping the save), shortens long text, and clamps a time in the future", async () => {
    const t = await pair();
    for (const url of ["https://evil.example.com", "/#/../x?y", "javascript:alert(1)", "/plan"]) {
      const res = await t.call("/api/sync", { user: ANA, body: { documents: [plan(5)], activity: [entry("aaaaaaaa1", "a", "a", url)] } });
      expect(res.status, url).toBe(200);
      expect((await res.json()).activity, url).toEqual([]);
    }
    await t.call("/api/sync", { user: ANA, body: { documents: [plan(6)], activity: [entry("aaaaaaaa2", "x".repeat(400), "y".repeat(400))] } });
    expect((await (await t.call("/api/sync", { user: ANA, body: { documents: [] } })).json()).activity[0].en).toHaveLength(160);
    await t.call("/api/sync", { user: ANA, body: { documents: [plan(1)], activity: [{ ...entry("aaaaaaaa9", "a", "a"), at: 9e15 }] } });
    expect((await (await t.call("/api/sync", { user: ANA, body: { documents: [] } })).json()).activity[0].at).toBeLessThanOrEqual(t.clock.t);
  });
});

describe("cooking together", () => {
  it("shares cooking progress, but only announces starting to cook together", async () => {
    const t = await pair();
    await t.call("/api/sync", { user: ANA, body: { documents: [doc("r1.s3", 10, { run: 1, done: true, timer: null }, "cook")] } });
    await settle();
    expect(t.pushSender.sent).toHaveLength(0);
    const seen = await (await t.call("/api/sync", { user: BOB, body: { documents: [] } })).json();
    expect(seen.documents.some((d: { kind: string; key: string }) => d.kind === "cook" && d.key === "r1.s3")).toBe(true);
    t.clock.t += 20_000;
    await t.call("/api/sync", { user: ANA, body: { documents: [doc("r1", 11, { together: true, run: 1, by: "ana" }, "cook")], activity: [entry("aaaaaaab1", "Gătește acum", "Cooking now", "/#/cook/r1")] } });
    await settle();
    expect(t.pushSender.sent[0]?.message.url).toBe("/#/cook/r1");
  });
});
