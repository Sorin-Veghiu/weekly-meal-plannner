import { describe, expect, it } from "vitest";
import { ServiceError, type NutritionLookup } from "../src/ports";
import { OpenFoodFactsLookup } from "../src/services/OpenFoodFactsLookup";
import { FakeClock, setup } from "./helpers";

const reply = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("OpenFoodFactsLookup", () => {
  it("keeps up to five distinct, plausible foods and rounds the calories", async () => {
    const lookup = new OpenFoodFactsLookup(reply({
      products: [
        { product_name: " Chickpeas ", nutriments: { "energy-kcal_100g": 119.4 } },
        { product_name: "chickpeas", nutriments: { "energy-kcal_100g": 121 } },   // same name again
        { product_name: "No energy", nutriments: {} },
        { product_name: "Typo", nutriments: { "energy-kcal_100g": 5000 } },       // not a real value
        { product_name: "", nutriments: { "energy-kcal_100g": 50 } },
        { product_name: "Hummus", nutriments: { "energy-kcal_100g": "166" } },
        { nutriments: { "energy-kcal_100g": 80 } },
        { product_name: "Falafel", nutriments: { "energy-kcal_100g": 333 } }
      ]
    }));
    expect(await lookup.search("chickpeas")).toEqual([
      { name: "Chickpeas", kcal100: 119 }, { name: "Hummus", kcal100: 166 }, { name: "Falafel", kcal100: 333 }
    ]);
  });

  it("sends the search words URL-encoded, with an app-only User-Agent", async () => {
    let seen: { url: string; ua: string | null } | undefined;
    const lookup = new OpenFoodFactsLookup(async (url, init) => {
      seen = { url, ua: new Headers(init?.headers).get("User-Agent") };
      return new Response(JSON.stringify({ products: [] }));
    });
    await lookup.search("mămăligă & ou");
    expect(seen!.url).toContain("search_terms=m%C4%83m%C4%83lig%C4%83+%26+ou");
    expect(seen!.ua).toBe("weekly-meal-planner/1.0");
  });

  it.each([
    ["a network failure", async () => { throw new TypeError("down"); }],
    ["an error status", reply({}, 503)],
    ["a page that is not the expected JSON", async () => new Response("<html>")],
    ["JSON of the wrong shape", reply({ products: "nope" })]
  ])("reports %s as lookup_unavailable", async (_, f) => {
    await expect(new OpenFoodFactsLookup(f).search("x")).rejects.toMatchObject({ status: 502, code: "lookup_unavailable" });
  });
});

describe("GET /api/nutrition/search", () => {
  const seen: string[] = [];
  const fake: NutritionLookup = { async search(q) { seen.push(q); return q === "boom" ? Promise.reject(new ServiceError(502, "lookup_unavailable")) : [{ name: q, kcal100: 100 }]; } };

  it("needs a login", async () => {
    const { call } = setup(new FakeClock(), fake);
    expect((await call("/api/nutrition/search?q=oats")).status).toBe(401);
    expect(seen).toEqual([]);
  });

  it("returns hits for a signed-in user and trims the query", async () => {
    const { call } = setup(new FakeClock(), fake);
    const res = await call("/api/nutrition/search?q=%20oats%20", { user: "a@x.com" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ results: [{ name: "oats", kcal100: 100 }] });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each(["", "a", "x".repeat(61)])("rejects the query %j", async (q) => {
    const { call } = setup(new FakeClock(), fake);
    expect((await call(`/api/nutrition/search?q=${q}`, { user: "a@x.com" })).status).toBe(400);
  });

  it("answers 502 when the database is down", async () => {
    const { call } = setup(new FakeClock(), fake);
    const res = await call("/api/nutrition/search?q=boom", { user: "a@x.com" });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "lookup_unavailable" });
  });
});
