import { describe, expect, it } from "vitest";
import { compose } from "../src/composition";
import type { NutritionGateway } from "../src/application/ports";
import { MemoryDocumentStore } from "../src/infrastructure/storage/MemoryDocumentStore";
import { seedBundle } from "../src/infrastructure/seed/seedBundle";
import { catalog } from "./helpers";

const open = (nutritionGateway?: NutritionGateway) => compose({ seed: seedBundle, store: new MemoryDocumentStore(), nutritionGateway });

describe("seed nutrition data", () => {
  it("gives every ingredient calories and a weight for every unit a recipe uses it in", () => {
    const missing: string[] = [];
    for (const r of catalog.recipes) {
      const units = (id: string, u: string | null | undefined) => {
        const item = catalog.item(id);
        if (item.kcal100 === undefined) missing.push(`${id}: kcal100`);
        if (u && !["g", "ml"].includes(u) && item.gramsPer?.[u as "pc"] === undefined && !["tsp", "tbsp", "pinch"].includes(u)) missing.push(`${id}: ${u}`);
      };
      r.slots.forEach((s) => s.options.forEach((o) => { if (o.itemId) units(o.itemId, o.quantity.unit); }));
    }
    for (const id of catalog.itemIds) if (catalog.item(id).side) {
      const u = catalog.item(id).side!.unit;
      if (!["g", "ml"].includes(u) && catalog.item(id).gramsPer?.[u] === undefined) missing.push(`${id}: side ${u}`);
    }
    expect(missing).toEqual([]);
  });
});

describe("calories of a built-in recipe", () => {
  it("is the cookbook figure until something changes, at any number of servings", async () => {
    const app = await open();
    for (const r of catalog.recipes) {
      if (r.kcalPerServing <= 0) continue;
      for (const n of [1, 2, 6]) {
        const k = app.recipes.kcal(app.recipes.resolve(r.id, n));
        expect(k.perServing, `${r.id} x${n}`).toBe(Math.round(r.kcalPerServing / 5) * 5);
        expect(k.partial).toBe(false);
      }
    }
  });

  it("moves when you remove, swap or add ingredients", async () => {
    const app = await open();
    const id = catalog.recipes.find((r) => r.kcalPerServing > 0 && r.slots.some((s) => s.options.some((o) => o.itemId === "olive_oil")))!.id;
    const base = app.recipes.kcal(app.recipes.resolve(id)).perServing!;

    const oilSlot = catalog.recipe(id).slots.find((s) => s.options.some((o) => o.itemId === "olive_oil"))!.slot;
    app.variants.update(id, (v) => v.withRemoved(oilSlot, true));
    const lighter = app.recipes.kcal(app.recipes.resolve(id)).perServing!;
    expect(lighter).toBeLessThan(base);

    app.variants.reset(id);
    app.variants.update(id, (v) => v.withCustom({ id: "c1", name: "Butter", amount: 20, unit: "g", kcal100: 717 }));
    const richer = app.recipes.kcal(app.recipes.resolve(id));
    expect(richer.partial).toBe(false);
    // 20 g of butter is written for the recipe's own number of servings, so each serving gets 20 g x 7.17 kcal / that number
    const expected = (20 * 7.17) / catalog.recipe(id).baseServings;
    expect(Math.abs(richer.perServing! - base - expected)).toBeLessThanOrEqual(5);
    expect(richer.perServing!).toBeGreaterThan(base);
  });

  it("says so when an added ingredient has no calories or no weight yet", async () => {
    const app = await open();
    const id = catalog.recipes.find((r) => r.kcalPerServing > 0)!.id;
    app.variants.update(id, (v) => v.withCustom({ id: "c1", name: "Mystery spread", amount: 30, unit: "g" }));
    let k = app.recipes.kcal(app.recipes.resolve(id));
    expect(k.partial).toBe(true);
    expect(k.unknown).toEqual([{ slot: "c1", missing: "kcal" }]);
    expect(k.perServing).toBe(Math.round(catalog.recipe(id).kcalPerServing / 5) * 5); // nothing is made up

    app.variants.update(id, (v) => v.withCustom({ id: "c1", name: "Avocado", amount: 1, unit: "pc", kcal100: 160 }));
    k = app.recipes.kcal(app.recipes.resolve(id));
    expect(k.unknown).toEqual([{ slot: "c1", missing: "weight" }]);

    app.variants.update(id, (v) => v.withCustom({ id: "c1", name: "Avocado", amount: 1, unit: "pc", kcal100: 160, gramsPerUnit: 150 }));
    k = app.recipes.kcal(app.recipes.resolve(id));
    expect(k.partial).toBe(false);
  });
});

describe("calories of your own recipe", () => {
  const TEXT = `Egg toast
Serves 2
Ingredients
- 4 eggs
- 2 slices wholegrain bread
- 1 tbsp olive oil
- 100 g dragonfruit
Instructions
1. Fry the eggs.`;

  it("adds up known ingredients, flags the unknown one, and completes once you give its calories", async () => {
    const app = await open();
    const id = app.userRecipes.add(app.userRecipes.draft(TEXT, "x"));
    let k = app.recipes.kcal(app.recipes.resolve(id));
    // 4 eggs (55 g, 1.43 kcal/g) + 2 slices (35 g, 2.5) + 1 tbsp oil (15 g, 8.84), for 2 servings
    expect(k.perServing).toBe(Math.round((4 * 55 * 1.43 + 2 * 35 * 2.5 + 15 * 8.84) / 2 / 5) * 5);
    expect(k.partial).toBe(true);
    const unknownSlot = k.unknown[0].slot;
    const itemId = app.recipes.resolve(id).ingredients.find((i) => i.slot === unknownSlot)!.itemId!;
    expect(itemId.startsWith("u-")).toBe(true);

    const before = k.perServing!;
    app.userRecipes.setNutrition(id, itemId, { kcal100: 60 });
    k = app.recipes.kcal(app.recipes.resolve(id));
    expect(k.partial).toBe(false);
    expect(k.perServing!).toBeGreaterThan(before); // + 100 g * 0.6 / 2 = 30
    expect(k.perServing! - before).toBeCloseTo(30, -1);
  });

  it("shows nothing at all when no ingredient is known", async () => {
    const app = await open();
    const id = app.userRecipes.add(app.userRecipes.draft("Mystery\nServes 1\nIngredients\n- 50 g dragonfruit\nInstructions\n1. Eat.", "x"));
    expect(app.recipes.kcal(app.recipes.resolve(id)).perServing).toBeNull();
  });

  it("stores the weight of one piece for an ingredient measured in pieces", async () => {
    const app = await open();
    const id = app.userRecipes.add(app.userRecipes.draft("Fruit\nServes 1\nIngredients\n- 2 dragonfruit\nInstructions\n1. Eat.", "x"));
    const ing = app.recipes.resolve(id).ingredients[0];
    app.userRecipes.setNutrition(id, ing.itemId!, { kcal100: 60 });
    expect(app.recipes.kcal(app.recipes.resolve(id)).unknown).toEqual([{ slot: ing.slot, missing: "weight" }]);
    app.userRecipes.setNutrition(id, ing.itemId!, { gramsPerUnit: { unit: ing.quantity.unit, grams: 250 } });
    expect(app.recipes.kcal(app.recipes.resolve(id)).perServing).toBe(300); // 2 x 250 g x 0.6
  });
});

describe("NutritionService", () => {
  it("ignores very short queries, trims, and passes server errors on", async () => {
    const seen: string[] = [];
    const app = await open({ async search(q) { seen.push(q); if (q === "boom") throw new Error("down"); return [{ name: q, kcal100: 50 }]; } });
    expect(await app.nutrition.search(" a ")).toEqual([]);
    expect(await app.nutrition.search("  oats ")).toEqual([{ name: "oats", kcal100: 50 }]);
    expect(seen).toEqual(["oats"]);
    await expect(app.nutrition.search("boom")).rejects.toThrow("down");
  });
});
