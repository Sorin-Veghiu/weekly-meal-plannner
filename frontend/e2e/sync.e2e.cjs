// Two devices of one person and a stranger, against `wrangler dev` with ENVIRONMENT=development (see worker/.dev.vars.example):
//   (cd worker && cp .dev.vars.example .dev.vars && npx wrangler d1 migrations apply DB --local && npx wrangler dev)
//   node e2e/sync.e2e.cjs http://localhost:8787
const { chromium, devices } = require("playwright");
const assert = require("node:assert/strict");
const base = process.argv[2] || "http://localhost:8787";
const stamp = Date.now().toString(36);
const ana = `ana-${stamp}@example.com`, bob = `bob-${stamp}@example.com`;

const device = async (browser, email, opts = devices["iPhone 14"]) => {
  const ctx = await browser.newContext({ ...opts, extraHTTPHeaders: { "X-Dev-User": email } });
  const page = await ctx.newPage();
  page.problems = [];
  page.on("console", (m) => { if (m.type() === "error") page.problems.push(m.text()); });
  page.on("pageerror", (e) => page.problems.push(e.message));
  await page.goto(base + "/#/settings");
  await page.getByRole("button", { name: "EN", exact: true }).click();
  return { ctx, page };
};
const planFor = async (page) => { await page.goto(base + "/#/plan"); await page.waitForSelector("#slot-0"); return page.inputValue("#slot-6"); };
const synced = (page) => page.waitForSelector("text=Synced", { timeout: 15000 });
// wait for the real request, not for a label that may already be on screen from the previous sync
const syncNow = async (page) => {
  await page.goto(base + "/#/settings");
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/sync") && r.status() === 200, { timeout: 15000 }),
    page.getByRole("button", { name: "Sync now" }).click()
  ]);
};

(async () => {
  const browser = await chromium.launch();
  const phone = await device(browser, ana);
  const laptop = await device(browser, ana, { viewport: { width: 1280, height: 900 } });
  const stranger = await device(browser, bob);

  await synced(phone.page);
  assert.match(await phone.page.textContent("main"), new RegExp(ana), "settings shows who is signed in");

  // phone: plan Wednesday breakfast (slot 6) = recipe r1
  await phone.page.goto(base + "/#/plan");
  await phone.page.selectOption("#slot-6", "r1");
  await syncNow(phone.page);

  // laptop (same person): pulls it
  await syncNow(laptop.page);
  assert.equal(await planFor(laptop.page), "r1", "second device receives the plan");

  // stranger: nothing
  await syncNow(stranger.page);
  assert.equal(await planFor(stranger.page), "", "another account sees nothing");

  // offline edit on the phone, then back online
  await phone.ctx.setOffline(true);
  await phone.page.goto(base + "/#/plan").catch(() => {});
  await phone.page.selectOption("#slot-7", "r2");
  await phone.ctx.setOffline(false);
  await syncNow(phone.page);
  await syncNow(laptop.page);
  await laptop.page.goto(base + "/#/plan"); await laptop.page.waitForSelector("#slot-0");
  assert.equal(await laptop.page.inputValue("#slot-7"), "r2", "offline edit reached the other device after reconnecting");

  // no CSP or script errors anywhere
  for (const d of [phone, laptop, stranger]) assert.deepEqual(d.page.problems.filter((p) => !/Failed to load resource|net::ERR/i.test(p)), [], "no console errors / CSP violations");

  // security headers are served on the app itself
  const res = await laptop.page.request.get(base + "/");
  assert.match(res.headers()["content-security-policy"] || "", /default-src 'self'/);
  assert.equal(res.headers()["x-content-type-options"], "nosniff");

  await browser.close();
  console.log("SYNC E2E OK");
})().catch((e) => { console.error(e); process.exit(1); });
