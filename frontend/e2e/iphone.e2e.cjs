// End-to-end check on an emulated iPhone 14: node e2e/iphone.e2e.cjs http://localhost:4173 [screenshotDir]
const { chromium, devices } = require("playwright");
const assert = require("node:assert/strict");

const base = process.argv[2] ?? "http://localhost:4173";
const shots = process.argv[3];

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices["iPhone 14"] });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  const shot = (n) => shots && page.screenshot({ path: `${shots}/${n}.png`, fullPage: false });

  await page.goto(base + "/");
  await page.waitForSelector(".card");
  assert.equal(await page.locator(".card").count(), 12, "12 recipes");
  assert.equal(await page.locator("h1").textContent(), "Planificator de mese");
  await shot("01-recipes-ro");

  await page.getByRole("button", { name: "EN", exact: true }).click();
  assert.equal(await page.locator("h1").textContent(), "Weekly Meal Planner");

  // search by an alternative ingredient
  await page.getByRole("searchbox").fill("turkey steak");
  await page.waitForSelector(".hit");
  assert.ok((await page.locator(".card").count()) >= 1);
  await page.getByRole("searchbox").fill("");

  // open recipe, scale to 4 servings
  await page.locator(".card", { hasText: "Warm chicken" }).click();
  await page.waitForSelector(".detail h2");
  await page.getByRole("group", { name: "Servings" }).first().getByRole("button", { name: "+" }).click();
  await page.getByRole("group", { name: "Servings" }).first().getByRole("button", { name: "+" }).click();
  const firstIng = await page.locator("ul.ing li").first().textContent();
  assert.match(firstIng, /700 g\s*chicken breast/i, firstIng);
  assert.ok((await page.locator(".reflux summary").textContent()).includes("reflux"));
  await shot("02-recipe-top");

  // swap protein, edit ingredients: add lime back -> reflux warning
  await page.getByRole("radio", { name: "turkey breast" }).click();
  await page.getByRole("button", { name: /Edit ingredients/ }).click();
  await page.getByRole("radio", { name: /^lime/ }).click();
  await page.waitForSelector(".reflux[open] .warn");
  assert.match(await page.locator(".reflux").textContent(), /lime/i);
  // custom ingredient
  await page.getByLabel("Ingredient", { exact: true }).fill("Avocado");
  await page.getByLabel("Amount (optional)").fill("1");
  await page.getByRole("button", { name: "+ Add" }).click();
  await page.waitForSelector("text=Avocado");
  await page.getByRole("button", { name: /Done/ }).click();
  await page.locator("ul.ing").scrollIntoViewIfNeeded();
  await shot("03-ingredients-edited");

  // the lime step now appears
  assert.ok(await page.locator(".step h5", { hasText: "Add lime" }).count() === 1, "lime step shown");

  // glossary popover
  await page.locator(".term").first().click();
  await page.waitForSelector(".modal");
  await shot("04-glossary");
  await page.getByRole("dialog").getByRole("button", { name: "Dismiss" }).click();

  // add to plan Monday
  await page.getByRole("button", { name: "Monday" }).click();
  await page.waitForSelector(".tabbar .n");

  // cook mode
  await page.getByRole("button", { name: /Start cooking/ }).first().click();
  await page.waitForSelector(".cook");
  assert.match(await page.locator(".cook p.small").first().textContent(), /Step 1 of \d+/);
  await page.getByRole("button", { name: /Next/ }).click();
  await page.getByRole("button", { name: /Next/ }).click();
  await shot("05-cook-mode");
  const timer = page.locator("button.timer");
  if (await timer.count()) { await timer.click(); await page.waitForSelector(".timer-box"); }
  await page.getByRole("button", { name: "✕" }).click();

  // shopping list: scaled + shelf names
  await page.goto(base + "/#/shop");
  await page.waitForSelector(".shop");
  const turkey = await page.locator(".shop li", { hasText: "turkey breast" }).textContent();
  assert.match(turkey, /700 g/);
  assert.match(turkey, /Putenbrustfilet/);
  assert.ok(await page.locator(".shop li", { hasText: "Avocado" }).count() === 1);
  await page.locator(".shop li").first().click();
  await shot("06-shopping");

  // plan tab
  await page.goto(base + "/#/plan");
  await page.waitForSelector(".prow");
  await shot("07-plan");

  // calendar weeks: next week starts empty, this week keeps its plan
  const weekLabel = async () => (await page.locator(".weeklabel strong").textContent()).trim();
  const thisWeek = await weekLabel();
  assert.match(thisWeek, /this week/);
  await page.getByRole("button", { name: "Next week" }).click();
  assert.doesNotMatch(await weekLabel(), /this week/);
  assert.equal(await page.locator(".prow-extra").count(), 0, "next week is empty");
  await shot("07b-next-week");
  await page.getByRole("button", { name: "This week", exact: true }).click();
  assert.equal(await weekLabel(), thisWeek);
  assert.equal(await page.locator(".prow-extra").count(), 1, "this week keeps its plan");

  // shopping list editing: add an item, change a quantity, remove one, restore it
  await page.goto(base + "/#/shop");
  await page.waitForSelector(".shop li");
  const before = await page.locator(".shop li").count();
  await page.getByLabel("Item", { exact: true }).fill("Birthday candles");
  await page.getByLabel("Amount (optional)").fill("1 pack");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  assert.equal(await page.locator(".shop li").count(), before + 1);
  await page.locator(".shop li", { hasText: "Birthday candles" }).waitFor();
  await page.getByRole("button", { name: "Change amount" }).first().click();
  await page.getByLabel("Change amount").fill("a lot");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.locator(".shop li", { hasText: "a lot" }).waitFor();
  await page.getByRole("button", { name: "Remove" }).first().click();
  assert.equal(await page.locator(".shop li").count(), before, "one removed");
  await shot("06b-shopping-edited");
  await page.getByRole("button", { name: "Put removed items back" }).click();
  assert.equal(await page.locator(".shop li").count(), before + 1);
  await page.goto(base + "/#/plan");
  await page.waitForSelector(".prow");

  // calories: an added ingredient with no calories makes the total incomplete until you give them or look them up
  await page.goto(base + "/#/recipe/r8"); // a recipe nothing above has edited
  await page.waitForSelector(".detail h2");
  const kcalText = async () => (await page.locator(".detail .meta").textContent()).replace(/\s+/g, " ");
  assert.match(await kcalText(), /≈ \d+ kcal/, "book figure shows");
  assert.equal(await page.locator(".kcal-panel").count(), 0, "nothing to fill in yet");
  await page.getByRole("button", { name: /Edit ingredients/ }).click();
  await page.getByPlaceholder("Ingredient").fill("Dragonfruit");
  await page.getByPlaceholder("Amount (optional)").fill("100");
  await page.locator("form.add-ing button[type=submit]").click();
  await page.getByRole("button", { name: /Done/ }).click();
  await page.locator(".kcal-panel").waitFor();
  assert.match(await kcalText(), /≥ \d+ kcal/, "incomplete total is marked");
  // this browser has no login, so the real Worker answers 401: the app says so instead of failing silently
  await page.getByRole("button", { name: /Look up online/ }).click();
  await page.getByText(/Sign in to look things up/).waitFor();
  // a database outage (502) is reported differently from a missing login
  await page.route("**/api/nutrition/search*", (route) => route.fulfill({ status: 502, json: { error: "lookup_unavailable" } }));
  await page.getByRole("button", { name: /Look up online/ }).click();
  await page.getByText(/Lookup isn't working right now/).waitFor();
  await page.unroute("**/api/nutrition/search*");
  // with a database answer, picking a hit fills the number in
  await page.route("**/api/nutrition/search*", (route) => route.fulfill({ json: { results: [{ name: "Dragon fruit, raw", kcal100: 60 }] } }));
  await page.getByRole("button", { name: /Look up online/ }).click();
  await page.getByRole("button", { name: /Dragon fruit, raw — 60/ }).click();
  await page.waitForFunction(() => /≈ \d+ kcal/.test(document.querySelector(".detail .meta").textContent));
  assert.equal(await page.locator(".kcal-panel").count(), 0, "nothing left to fill in");
  await shot("06c-kcal");
  await page.unroute("**/api/nutrition/search*");
  await page.goto(base + "/#/plan");
  await page.waitForSelector(".prow");

  // persistence across reload
  await page.reload();
  await page.waitForSelector(".prow");
  assert.equal(await page.locator(".tabbar .n").textContent(), "1");
  assert.equal(await page.locator("h1").textContent(), "Weekly Meal Planner");

  // offline: service worker serves the app shell
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 });
  await ctx.setOffline(true);
  await page.goto(base + "/#/");
  await page.waitForSelector(".card");
  assert.equal(await page.locator(".card").count(), 12, "works offline");
  await ctx.setOffline(false);

  // dark mode render
  const dark = await browser.newContext({ ...devices["iPhone 14"], colorScheme: "dark" });
  const dp = await dark.newPage();
  await dp.goto(base + "/#/recipe/r4");
  await dp.waitForSelector(".detail h2");
  if (shots) await dp.screenshot({ path: `${shots}/08-dark.png` });

  // manifest + icons
  const manifest = await (await page.request.get(base + "/manifest.webmanifest")).json();
  assert.equal(manifest.short_name, "Meal Planner");
  assert.equal(manifest.display, "standalone");
  assert.equal((await page.request.get(base + "/icons/apple-touch-icon.png")).status(), 200);

  // no horizontal scroll at phone width
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  assert.equal(overflow, false, "no horizontal scroll");

  assert.deepEqual(errors, [], "no page errors");
  await browser.close();
  console.log("E2E OK");
})().catch((e) => { console.error(e); process.exit(1); });
