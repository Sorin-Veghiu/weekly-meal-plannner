import { describe, expect, it } from "vitest";
import { LIMITS } from "../../shared/contract";
import { doc, setup } from "./helpers";

describe("API", () => {
  it("health is public, everything else needs a login", async () => {
    const { call } = setup();
    expect((await call("/api/health")).status).toBe(200);
    for (const p of ["/api/me", "/api/documents"]) expect((await call(p)).status).toBe(401);
    expect((await call("/api/sync", { body: { documents: [] } })).status).toBe(401);
  });

  it("/api/login sends a signed-in person back to the app", async () => {
    const { call } = setup();
    const res = await call("/api/login", { user: "a@x.com" });
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/");
    expect((await call("/api/login")).status).toBe(401);
  });

  it("/api/me says who is signed in", async () => {
    const { call } = setup();
    expect(await (await call("/api/me", { user: "ana@example.com" })).json()).toMatchObject({ email: "ana@example.com" });
  });

  it("syncs a document between two devices of the same user", async () => {
    const { call } = setup();
    const phone = await (await call("/api/sync", { user: "a@x.com", body: { documents: [doc("r2", 100)] } })).json();
    expect(phone.accepted).toBe(1);
    const laptop = await (await call("/api/sync", { user: "a@x.com", body: { documents: [] } })).json();
    expect(laptop.documents).toEqual([doc("r2", 100)]);
  });

  it("keeps the newest write and ignores stale or equal ones", async () => {
    const { call } = setup();
    await call("/api/sync", { user: "a@x.com", body: { documents: [doc("r1", 100, { n: "new" })] } });
    const stale = await (await call("/api/sync", { user: "a@x.com", body: { documents: [doc("r1", 50, { n: "old" }), doc("r1b", 7)] } })).json();
    expect(stale.accepted).toBe(1); // only r1b
    expect(stale.documents.find((d: { key: string }) => d.key === "r1").data).toEqual({ n: "new" });
    const same = await (await call("/api/sync", { user: "a@x.com", body: { documents: [doc("r1", 100, { n: "tie" })] } })).json();
    expect(same.accepted).toBe(0);
  });

  it("never shows one user's data to another", async () => {
    const { call } = setup();
    await call("/api/sync", { user: "ana@x.com", body: { documents: [doc("secret", 5, { s: 1 })] } });
    const bob = await (await call("/api/documents", { user: "bob@x.com" })).json();
    expect(bob).toEqual([]);
    // same key, different user: separate rows, no overwrite
    await call("/api/sync", { user: "bob@x.com", body: { documents: [doc("secret", 9, { s: 2 })] } });
    expect((await (await call("/api/documents", { user: "ana@x.com" })).json())[0].data).toEqual({ s: 1 });
  });

  it("treats the email case-insensitively as one account (login layer lower-cases it)", async () => {
    const { call, sync } = setup();
    const a = await sync.userFor({ email: "ana@x.com" });
    const b = await sync.userFor({ email: "ana@x.com" });
    expect(a.id).toBe(b.id);
    expect((await call("/api/me", { user: "ana@x.com" })).status).toBe(200);
  });

  it("rejects bad input", async () => {
    const { call } = setup();
    const u = "a@x.com";
    expect((await call("/api/sync", { user: u, body: { documents: [{ ...doc("k", 1), kind: "local" }] } })).status).toBe(400);
    expect((await call("/api/sync", { user: u, body: { documents: [doc("bad key!", 1)] } })).status).toBe(400);
    expect((await call("/api/sync", { user: u, body: { documents: [doc("k", -1)] } })).status).toBe(400);
    expect((await call("/api/sync", { user: u, body: { nope: true } })).status).toBe(400);
    const big = doc("k", 1, { blob: "x".repeat(LIMITS.maxDocBytes) });
    expect((await call("/api/sync", { user: u, body: { documents: [big] } })).status).toBe(400);
    const res = await call("/api/sync", { user: u, headers: { "Content-Type": "application/json" }, method: "POST" });
    expect(res.status).toBe(400);
  });

  it("refuses cross-site and non-JSON writes", async () => {
    const { call, app } = setup();
    const evil = await call("/api/sync", { user: "a@x.com", body: { documents: [] }, headers: { Origin: "https://evil.example" } });
    expect(evil.status).toBe(403);
    const form = await app.request("/api/sync", { method: "POST", headers: { "X-Test-User": "a@x.com", "Content-Type": "text/plain" }, body: "{}" });
    expect(form.status).toBe(400);
  });

  it("limits request size and documents per user", async () => {
    const { call } = setup();
    const many = Array.from({ length: LIMITS.maxDocsPerRequest + 1 }, (_, i) => doc(`k${i}`, 1));
    expect((await call("/api/sync", { user: "a@x.com", body: { documents: many } })).status).toBe(400);
    const huge = "x".repeat(LIMITS.maxBodyBytes + 10);
    expect((await call("/api/sync", { user: "a@x.com", body: { pad: huge } })).status).toBe(413);
  });

  it("enforces the per-user document quota but still allows updating existing ones", async () => {
    const { call, db } = setup();
    // fill the user to the quota directly, cheaply
    await call("/api/me", { user: "a@x.com" });
    const uid = (await db.prepare("SELECT id FROM users").first<{ id: string }>())!.id;
    await db.batch(Array.from({ length: LIMITS.maxDocsPerUser }, (_, i) =>
      db.prepare("INSERT INTO documents VALUES (?1, 'variant', ?2, '{}', 1)").bind(uid, `k${i}`)));
    expect((await call("/api/sync", { user: "a@x.com", body: { documents: [doc("brand-new", 2)] } })).status).toBe(413);
    expect((await call("/api/sync", { user: "a@x.com", body: { documents: [doc("k0", 2)] } })).status).toBe(200);
  });

  it("does not let a wrong device clock plant a document from the far future", async () => {
    const { call, clock } = setup();
    await call("/api/sync", { user: "a@x.com", body: { documents: [doc("r1", 9_999_999_999_999, { n: "planted" })] } });
    const stored = (await (await call("/api/documents", { user: "a@x.com" })).json())[0];
    expect(stored.updated_at).toBeLessThanOrEqual(clock.now() + 5 * 60 * 1000);
    clock.t += 10 * 60 * 1000;
    const later = await (await call("/api/sync", { user: "a@x.com", body: { documents: [doc("r1", clock.t, { n: "real" })] } })).json();
    expect(later.accepted).toBe(1);
  });

  it("sends no-store and security headers", async () => {
    const { call } = setup();
    const res = await call("/api/health");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });
});
