import { describe, expect, it } from "vitest";
import { doc, setup } from "./helpers";

const ANA = "ana@x.com", BOB = "bob@x.com";
const PHONE = (n: number) => ({ endpoint: `https://web.push.apple.com/phone-${n}`, keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } });
const settle = () => new Promise((r) => setTimeout(r, 20));

async function pair() {
  const t = setup();
  await t.call("/api/space/invite", { user: ANA, body: { email: BOB } });
  await t.call("/api/space/join", { user: BOB, body: { ownerEmail: ANA } });
  return t;
}

describe("registering a phone", () => {
  it("serves the public key, registers and removes a phone, and says whether one is registered", async () => {
    const t = setup();
    expect((await (await t.call("/api/push/key", { user: ANA })).json()).publicKey).toBe("BFAKEPUBLICKEY");
    expect((await (await t.call("/api/push", { user: ANA })).json()).enabled).toBe(false);
    expect((await (await t.call("/api/push/subscribe", { user: ANA, body: PHONE(1) })).json()).enabled).toBe(true);
    expect((await (await t.call("/api/push", { user: ANA })).json()).enabled).toBe(true);
    expect((await (await t.call("/api/push/unsubscribe", { user: ANA, body: { endpoint: PHONE(1).endpoint } })).json()).enabled).toBe(false);
  });

  it("refuses addresses that are not a real push service, so the server cannot be pointed at arbitrary URLs", async () => {
    const t = setup();
    for (const endpoint of ["https://evil.example.com/x", "http://web.push.apple.com/x", "https://web.push.apple.com:8443/x", "https://web.push.apple.com.evil.com/x", "https://169.254.169.254/latest"]) {
      const res = await t.call("/api/push/subscribe", { user: ANA, body: { ...PHONE(1), endpoint } });
      expect(res.status, endpoint).toBe(400);
    }
    expect((await t.call("/api/push/subscribe", { user: ANA, body: { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: PHONE(1).keys } })).status).toBe(200);
  });

  it("needs a signed-in person and only lets you remove your own phone", async () => {
    const t = setup();
    expect((await t.call("/api/push")).status).toBe(401);
    await t.call("/api/push/subscribe", { user: ANA, body: PHONE(1) });
    await t.call("/api/push/unsubscribe", { user: BOB, body: { endpoint: PHONE(1).endpoint } });
    expect((await (await t.call("/api/push", { user: ANA })).json()).enabled).toBe(true);
  });
});

describe("telling the other person about a change", () => {
  it("notifies the other person (not the one who changed it), in their language", async () => {
    const t = await pair();
    await t.call("/api/push/subscribe", { user: BOB, body: PHONE(2) });
    await t.call("/api/push/subscribe", { user: ANA, body: PHONE(1) });
    await t.call("/api/sync", { user: BOB, body: { documents: [doc("user", 1, { lang: "en" }, "prefs")] } });
    await t.call("/api/sync", { user: ANA, body: { documents: [doc("w2026-W50", 10, { v: 1 }, "plan")], activity: [{ id: `act-${Math.random().toString(36).slice(2, 12)}`, at: 1, ro: "ro text", en: "en text", url: "/#/plan" }] } });
    await settle();
    expect(t.pushSender.sent).toHaveLength(1);
    expect(t.pushSender.sent[0].to.endpoint).toBe(PHONE(2).endpoint);
    expect(t.pushSender.sent[0].message).toMatchObject({ title: "Weekly Meal Planner", body: "ana: en text", url: "/#/plan" });
  });

  it("works the other way round, and defaults to Romanian", async () => {
    const t = await pair();
    await t.call("/api/push/subscribe", { user: ANA, body: PHONE(1) });
    await t.call("/api/sync", { user: BOB, body: { documents: [doc("u-x", 10, { v: 1 }, "recipe")], activity: [{ id: `act-${Math.random().toString(36).slice(2, 12)}`, at: 1, ro: "ro text", en: "en text", url: "/#/plan" }] } });
    await settle();
    expect(t.pushSender.sent[0].message.body).toBe("bob: ro text");
  });

  it("sends one message per burst, then again after the quiet period", async () => {
    const t = await pair();
    await t.call("/api/push/subscribe", { user: BOB, body: PHONE(2) });
    for (let i = 0; i < 3; i++) await t.call("/api/sync", { user: ANA, body: { documents: [doc("w2026-W50", 10 + i, { v: i }, "plan")], activity: [{ id: `act-${Math.random().toString(36).slice(2, 12)}`, at: 1, ro: "ro text", en: "en text", url: "/#/plan" }] } });
    await settle();
    expect(t.pushSender.sent).toHaveLength(1);
    t.clock.t += 16_000;
    await t.call("/api/sync", { user: ANA, body: { documents: [doc("w2026-W50", 99, { v: 9 }, "plan")], activity: [{ id: `act-${Math.random().toString(36).slice(2, 12)}`, at: 1, ro: "ro text", en: "en text", url: "/#/plan" }] } });
    await settle();
    expect(t.pushSender.sent).toHaveLength(2);
  });

  it("sends a test message to the caller's own phones and records the answer", async () => {
    const t = await pair();
    await t.call("/api/push/subscribe", { user: BOB, body: PHONE(2) });
    const res = await t.call("/api/push/test", { user: BOB, body: {} });
    expect(res.status).toBe(200);
    expect((await res.json()).results).toEqual([{ status: 201, outcome: "sent" }]);
    expect(t.pushSender.sent[0]?.message.tag).toBe("test");
    const row = await t.db.prepare("SELECT status, outcome FROM push_log").first();
    expect(row).toMatchObject({ status: 201, outcome: "sent" });
  });

  it("stays quiet when a phone re-sends what the server already has, or sends no description", async () => {
    const t = await pair();
    await t.call("/api/push/subscribe", { user: BOB, body: PHONE(2) });
    await t.call("/api/sync", { user: ANA, body: { documents: [doc("w2026-W50", 10, { v: 1 }, "plan")] } }); // no description
    await settle();
    expect(t.pushSender.sent).toHaveLength(0);
    t.clock.t += 60_000;
    // cooking together: one cooking step is new, the plan is re-sent unchanged; the app describes nothing
    await t.call("/api/sync", { user: ANA, body: { documents: [doc("w2026-W50", 10, { v: 1 }, "plan"), doc("r4.s3", 20, { run: 1, done: true, timer: null }, "cook")] } });
    await settle();
    expect(t.pushSender.sent).toHaveLength(0);
  });

  it("stays quiet for private data, when nobody else is in the space, and for people who did not agree", async () => {
    const solo = setup();
    await solo.call("/api/push/subscribe", { user: ANA, body: PHONE(1) });
    await solo.call("/api/sync", { user: ANA, body: { documents: [doc("w2026-W50", 10, {}, "plan")], activity: [{ id: `act-${Math.random().toString(36).slice(2, 12)}`, at: 1, ro: "ro text", en: "en text", url: "/#/plan" }] } });
    const t = await pair();
    await t.call("/api/push/subscribe", { user: BOB, body: PHONE(2) });
    await t.call("/api/sync", { user: ANA, body: { documents: [doc("user", 10, { lang: "en" }, "prefs")] } });
    const none = await pair();
    await none.call("/api/sync", { user: ANA, body: { documents: [doc("w2026-W50", 10, {}, "plan")], activity: [{ id: `act-${Math.random().toString(36).slice(2, 12)}`, at: 1, ro: "ro text", en: "en text", url: "/#/plan" }] } });
    await settle();
    expect(solo.pushSender.sent).toHaveLength(0);
    expect(t.pushSender.sent).toHaveLength(0);
    expect(none.pushSender.sent).toHaveLength(0);
  });

  it("forgets a phone the push service says is gone, and a failing push never fails the save", async () => {
    const t = await pair();
    await t.call("/api/push/subscribe", { user: BOB, body: PHONE(2) });
    t.pushSender.outcome = "gone";
    const res = await t.call("/api/sync", { user: ANA, body: { documents: [doc("w2026-W50", 10, {}, "plan")], activity: [{ id: `act-${Math.random().toString(36).slice(2, 12)}`, at: 1, ro: "ro text", en: "en text", url: "/#/plan" }] } });
    await settle();
    expect(res.status).toBe(200);
    expect((await (await t.call("/api/push", { user: BOB })).json()).enabled).toBe(false);
  });
});

describe("the server's own key pair", () => {
  it("is made once, kept in the database, and reused (also by another instance)", async () => {
    const { createD1 } = await import("./sqliteD1");
    const { D1PushRepository } = await import("../src/repositories/D1PushRepository");
    const { WebPushSender } = await import("../src/push/WebPushSender");
    const repo = new D1PushRepository(createD1());
    expect(await repo.vapid()).toBeNull();
    const a = new WebPushSender(repo, "https://x"), b = new WebPushSender(repo, "https://x");
    const [k1, k2] = await Promise.all([a.publicKey(), b.publicKey()]);
    expect(k1).toBe(k2);
    expect((await repo.vapid())!.publicKey).toBe(k1);
    expect(k1).toMatch(/^B[A-Za-z0-9_-]{86}$/);
  });
});
