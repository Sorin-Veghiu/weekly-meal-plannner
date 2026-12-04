import { describe, expect, it } from "vitest";
import { LIMITS } from "../../shared/contract";
import { doc, setup } from "./helpers";

const ANA = "ana@x.com", BOB = "bob@x.com", EVE = "eve@x.com";

/** Ana invites Bob and Bob joins. */
async function joined() {
  const t = setup();
  await t.call("/api/space/invite", { user: ANA, body: { email: BOB } });
  const res = await t.call("/api/space/join", { user: BOB, body: { ownerEmail: ANA } });
  expect(res.status).toBe(200);
  return t;
}
const keys = async (t: ReturnType<typeof setup>, user: string) =>
  (await (await t.call("/api/documents", { user })).json()).map((d: { kind: string; key: string }) => `${d.kind}/${d.key}`).sort();

describe("sharing: who can see what", () => {
  it("a member sees the owner's plans, recipes and recipe edits, and the owner sees the member's changes", async () => {
    const t = await joined();
    await t.call("/api/sync", { user: ANA, body: { documents: [doc("w2026-W49", 10, { v: "ana plan" }, "plan"), doc("r1", 10, { v: 1 }, "variant"), doc("u-x", 10, { v: 1 }, "recipe")] } });
    expect(await keys(t, BOB)).toEqual(["plan/w2026-W49", "recipe/u-x", "variant/r1"]);

    await t.call("/api/sync", { user: BOB, body: { documents: [doc("w2026-W50", 20, { v: "bob plan" }, "plan")] } });
    expect(await keys(t, ANA)).toEqual(["plan/w2026-W49", "plan/w2026-W50", "recipe/u-x", "variant/r1"]);
  });

  it("shares ingredient changes too, so a rename reaches the other person", async () => {
    const t = await joined();
    const res = await t.call("/api/sync", { user: ANA, body: { documents: [doc("garlic", 10, { patch: { name: { ro: "usturoi nou", en: "new garlic" } } }, "item")] } });
    expect(res.status).toBe(200);
    expect(await keys(t, BOB)).toEqual(["item/garlic"]);
  });

  it("keeps preferences private to each person", async () => {
    const t = await joined();
    await t.call("/api/sync", { user: ANA, body: { documents: [doc("user", 10, { lang: "ro" }, "prefs")] } });
    await t.call("/api/sync", { user: BOB, body: { documents: [doc("user", 11, { lang: "en" }, "prefs")] } });
    const ana = (await (await t.call("/api/documents", { user: ANA })).json()).find((d: { kind: string }) => d.kind === "prefs");
    const bob = (await (await t.call("/api/documents", { user: BOB })).json()).find((d: { kind: string }) => d.kind === "prefs");
    expect(ana.data).toEqual({ lang: "ro" });
    expect(bob.data).toEqual({ lang: "en" });
  });

  it("never shows a stranger anything", async () => {
    const t = await joined();
    await t.call("/api/sync", { user: ANA, body: { documents: [doc("w1", 10, { v: 1 }, "plan")] } });
    expect(await keys(t, EVE)).toEqual([]);
    const sync = await (await t.call("/api/sync", { user: EVE, body: { documents: [] } })).json();
    expect(sync.documents).toEqual([]);
  });

  it("hides a member's own older plans while they are in someone else's space, and gives them back after they leave", async () => {
    const t = setup();
    await t.call("/api/sync", { user: BOB, body: { documents: [doc("w1", 5, { v: "bob alone" }, "plan")] } });
    await t.call("/api/space/invite", { user: ANA, body: { email: BOB } });
    await t.call("/api/space/join", { user: BOB, body: { ownerEmail: ANA } });
    expect(await keys(t, BOB)).toEqual([]); // Ana's space has nothing yet; Bob's own plan is out of sight, not deleted
    await t.call("/api/space/leave", { user: BOB, body: {} });
    expect(await keys(t, BOB)).toEqual(["plan/w1"]);
  });

  it("stops a removed member from reading or writing the shared data", async () => {
    const t = await joined();
    await t.call("/api/sync", { user: ANA, body: { documents: [doc("w1", 10, { v: 1 }, "plan")] } });
    expect((await t.call("/api/space/remove", { user: ANA, body: { email: BOB } })).status).toBe(200);
    expect(await keys(t, BOB)).toEqual([]);
    await t.call("/api/sync", { user: BOB, body: { documents: [doc("w9", 50, { v: "late" }, "plan")] } });
    expect(await keys(t, ANA)).toEqual(["plan/w1"]); // Bob's write went to his own space
  });

  it("reports the shared scope so a device can tell when it changed", async () => {
    const t = await joined();
    const ana = await (await t.call("/api/me", { user: ANA })).json();
    const bob = await (await t.call("/api/me", { user: BOB })).json();
    const eve = await (await t.call("/api/me", { user: EVE })).json();
    expect(bob.scope).toBe(ana.scope);
    expect(eve.scope).not.toBe(ana.scope);
    expect([ana.shared, bob.shared, eve.shared]).toEqual([false, true, false]);
  });
});

describe("sharing: invitations and membership rules", () => {
  it("only lets an invited address join, with the same answer whether or not the owner exists", async () => {
    const t = setup();
    await t.call("/api/space/invite", { user: ANA, body: { email: BOB } });
    const notInvited = await t.call("/api/space/join", { user: EVE, body: { ownerEmail: ANA } });
    const noSuchOwner = await t.call("/api/space/join", { user: EVE, body: { ownerEmail: "nobody@x.com" } });
    expect(notInvited.status).toBe(404);
    expect(noSuchOwner.status).toBe(404);
    expect(await notInvited.json()).toEqual(await noSuchOwner.json());
  });

  it("matches email addresses ignoring case", async () => {
    const t = setup();
    await t.call("/api/space/invite", { user: ANA, body: { email: "  Bob@X.com " } });
    expect((await t.call("/api/space/join", { user: BOB, body: { ownerEmail: "ANA@x.com" } })).status).toBe(200);
  });

  it("shows an invited person the invitation, and nobody else", async () => {
    const t = setup();
    await t.call("/api/space/invite", { user: ANA, body: { email: BOB } });
    expect((await (await t.call("/api/space", { user: BOB })).json()).pending).toEqual([{ ownerEmail: ANA }]);
    expect((await (await t.call("/api/space", { user: EVE })).json()).pending).toEqual([]);
    const ana = await (await t.call("/api/space", { user: ANA })).json();
    expect(ana).toMatchObject({ role: "none", invites: [BOB], members: [] });
  });

  it("describes the space to both sides after joining", async () => {
    const t = await joined();
    expect(await (await t.call("/api/space", { user: ANA })).json()).toMatchObject({ role: "owner", members: [BOB], invites: [] });
    expect(await (await t.call("/api/space", { user: BOB })).json()).toMatchObject({ role: "member", ownerEmail: ANA, members: [BOB] });
  });

  it("consumes the invitation on joining, so the same invitation cannot be reused", async () => {
    const t = await joined();
    await t.call("/api/space/leave", { user: BOB, body: {} });
    expect((await t.call("/api/space/join", { user: BOB, body: { ownerEmail: ANA } })).status).toBe(404);
  });

  it("allows one space per person", async () => {
    const t = await joined();
    await t.call("/api/space/invite", { user: EVE, body: { email: BOB } });
    expect((await t.call("/api/space/join", { user: BOB, body: { ownerEmail: EVE } })).status).toBe(409);
  });

  it("does not let someone with members join another space, or a member invite others", async () => {
    const t = await joined();
    await t.call("/api/space/invite", { user: EVE, body: { email: ANA } });
    expect((await t.call("/api/space/join", { user: ANA, body: { ownerEmail: EVE } })).status).toBe(409);
    expect((await t.call("/api/space/invite", { user: BOB, body: { email: EVE } })).status).toBe(403);
  });

  it("only the owner can remove a member, and cannot remove a stranger", async () => {
    const t = await joined();
    expect((await t.call("/api/space/remove", { user: BOB, body: { email: BOB } })).status).toBe(404);
    expect((await t.call("/api/space/remove", { user: EVE, body: { email: BOB } })).status).toBe(404);
    expect((await t.call("/api/space/remove", { user: ANA, body: { email: EVE } })).status).toBe(404);
    expect((await t.call("/api/space/leave", { user: EVE, body: {} })).status).toBe(404);
  });

  it("withdraws an invitation", async () => {
    const t = setup();
    await t.call("/api/space/invite", { user: ANA, body: { email: BOB } });
    await t.call("/api/space/uninvite", { user: ANA, body: { email: BOB } });
    expect((await t.call("/api/space/join", { user: BOB, body: { ownerEmail: ANA } })).status).toBe(404);
  });

  it("rejects inviting yourself, bad addresses and bad bodies, and needs a login", async () => {
    const t = setup();
    expect((await t.call("/api/space/invite", { user: ANA, body: { email: ANA } })).status).toBe(400);
    expect((await t.call("/api/space/invite", { user: ANA, body: { email: "not-an-email" } })).status).toBe(400);
    expect((await t.call("/api/space/invite", { user: ANA, body: {} })).status).toBe(400);
    expect((await t.call("/api/space")).status).toBe(401);
    expect((await t.call("/api/space/invite", { body: { email: BOB } })).status).toBe(401);
  });

  it("caps invitations and members", async () => {
    const t = setup();
    for (let i = 0; i < LIMITS.maxSpaceInvites; i++) expect((await t.call("/api/space/invite", { user: ANA, body: { email: `p${i}@x.com` } })).status).toBe(200);
    expect((await t.call("/api/space/invite", { user: ANA, body: { email: "one-too-many@x.com" } })).status).toBe(409);
    // inviting the same address twice is not an error and does not use a slot
    expect((await t.call("/api/space/invite", { user: ANA, body: { email: "p0@x.com" } })).status).toBe(200);
  });
});
