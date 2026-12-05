import { describe, expect, it } from "vitest";
import { RecipeVariant } from "../src/domain/RecipeVariant";
import { catalog, resolver } from "./helpers";

const r1 = catalog.recipe("r1");
const find = (r: ReturnType<typeof resolver.resolve>, slot: string) => r.ingredients.find((i) => i.slot === slot)!;

describe("RecipeResolver", () => {
  it("uses recipe defaults for an empty variant", () => {
    const r = resolver.resolve(r1, RecipeVariant.empty("r1"));
    expect(r.servings).toBe(2);
    expect(r.proteinId).toBe("chicken_breast");
    expect(find(r, "protein").quantity.amount).toBe(350);
    expect(find(r, "lime").omitted).toBe(false);
    expect(find(r, "lime").itemId).toBe("lime");
    expect(find(r, "lime").changed).toBe(false);
    expect(resolver.resolve(r1, RecipeVariant.empty("r1").withChoice("lime", 0, 1)).ingredients.find((i) => i.slot === "lime")!.omitted).toBe(true);
  });

  it("scales every quantity with servings", () => {
    const r = resolver.resolve(r1, RecipeVariant.empty("r1"), 4);
    expect(r.factor).toBe(2);
    expect(find(r, "protein").quantity.amount).toBe(700);
    expect(find(r, "yogurt").quantity.amount).toBe(160);
    expect(find(r, "salt").quantity.isToTaste).toBe(true);
  });

  it("clamps servings to 1..6", () => {
    expect(resolver.resolve(r1, RecipeVariant.empty("r1"), 12).servings).toBe(6);
    expect(resolver.resolve(r1, RecipeVariant.empty("r1"), 0).servings).toBe(1);
  });

  it("applies protein, side, option choices, removals and custom ingredients", () => {
    const v = RecipeVariant.empty("r1")
      .withProtein("turkey_breast").withSide("basmati_rice")
      .withChoice("lime", 1).withRemoved("feta", true)
      .withCustom({ id: "c1", name: "Avocado", amount: 1, unit: "pc" });
    const r = resolver.resolve(r1, v, 2);
    expect(r.proteinId).toBe("turkey_breast");
    expect(find(r, "side").itemId).toBe("basmati_rice");
    expect(find(r, "lime").itemId).toBe("lime");
    expect(find(r, "lime").irritant).toBe("citrus");
    expect(find(r, "feta").omitted).toBe(true);
    expect(find(r, "c1").customName).toBe("Avocado");
  });

  it("stores amount overrides per base serving and scales them", () => {
    const v = RecipeVariant.empty("r1").withAmount("yogurt", 100);
    expect(find(resolver.resolve(r1, v, 4), "yogurt").quantity.amount).toBe(200);
  });

  it("ignores an unknown protein left over from old data", () => {
    const v = RecipeVariant.empty("r1").withProtein("beef_steak");
    expect(resolver.resolve(r1, v).proteinId).toBe("chicken_breast");
  });

  it("adjusts total time when a slower side is chosen", () => {
    const r3 = catalog.recipe("r3"); // default potatoes (15 min)
    const base = resolver.resolve(r3, RecipeVariant.empty("r3")).minutes;
    const slower = resolver.resolve(r3, RecipeVariant.empty("r3").withSide("sweet_potato")).minutes;
    expect(slower).toBeGreaterThan(base);
  });
});

describe("RecipeVariant", () => {
  it("is immutable and resets to the original but keeps servings", () => {
    const a = RecipeVariant.empty("r1").withServings(3);
    const b = a.withChoice("lime", 1).withStepNote("s2", "my text");
    expect(a.choice("lime")).toBe(0);
    expect(b.isPristine).toBe(false);
    const c = b.reset();
    expect(c.isPristine).toBe(true);
    expect(c.servings).toBe(3);
  });

  it("round-trips through JSON", () => {
    const v = RecipeVariant.empty("r2").withProtein("turkey_breast").withAmount("yogurt", 200);
    const back = RecipeVariant.fromJSON(JSON.parse(JSON.stringify(v.toJSON())));
    expect(back.protein).toBe("turkey_breast");
    expect(back.amount("yogurt")).toBe(200);
  });
});
