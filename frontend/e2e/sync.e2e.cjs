// Two devices syncing through the FastAPI backend: node e2e/sync.e2e.cjs http://localhost:8000 <token>
const { chromium, devices } = require("playwright");
const assert = require("node:assert/strict");
const [base = "http://localhost:8000", token] = process.argv.slice(2);

async function connect(page) {
  await page.goto(base + "/#/settings");
  await page.getByRole("button", { name: "EN", exact: true }).click();
  await page.getByLabel("Server address").fill(base);
  await page.getByLabel("Token").fill(token);
  await page.getByRole("button", { name: "Connect" }).click();
  await page.waitForSelector("text=Synced");
}

(async () => {
  const browser = await chromium.launch();
  const phone = await (await browser.newContext({ ...devices["iPhone 14"] })).newPage();
  const laptop = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();

  await connect(phone);
  await phone.goto(base + "/#/plan");
  await phone.getByRole("combobox", { name: "Monday" }).selectOption("r2");
  await phone.goto(base + "/#/recipe/r2");
  await phone.getByRole("radio", { name: "turkey breast" }).click();
  await phone.goto(base + "/#/settings");
  await phone.getByRole("button", { name: "Sync now" }).click();
  await phone.waitForSelector("text=Synced");

  await connect(laptop);
  await laptop.goto(base + "/#/plan");
  await laptop.waitForSelector(".prow");
  assert.equal(await laptop.getByRole("combobox", { name: "Monday" }).inputValue(), "r2", "plan synced");
  await laptop.goto(base + "/#/recipe/r2");
  assert.equal(await laptop.getByRole("radio", { name: "turkey breast" }).getAttribute("aria-checked"), "true", "variant synced");
  await browser.close();
  console.log("SYNC E2E OK");
})().catch((e) => { console.error(e); process.exit(1); });
