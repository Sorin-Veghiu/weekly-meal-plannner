import { describe, expect, it } from "vitest";
import { DietaryAdvisor } from "../src/domain/DietaryAdvisor";
import { GlossaryLinker } from "../src/domain/GlossaryLinker";
import { MealPlan, slotOf } from "../src/domain/MealPlan";
import { Week } from "../src/domain/Week";
import { RecipeQuery } from "../src/domain/RecipeQuery";
import { RecipeVariant } from "../src/domain/RecipeVariant";
import { ShelfNameResolver } from "../src/domain/ShelfNameResolver";
import { ShoppingListBuilder } from "../src/domain/ShoppingListBuilder";
import { PlanService } from "../src/application/services";
import { catalog, resolver } from "./helpers";

const advisor = new DietaryAdvisor(catalog);
const builder = new ShoppingListBuilder(catalog, new ShelfNameResolver(catalog));

describe("DietaryAdvisor", () => {
  it("lists triggers avoided by default and none present", () => {
    const o = advisor.observe(resolver.resolve(catalog.recipe("r1"), RecipeVariant.empty("r1")), "en");
    expect(o.present).toEqual([]);
    const tags = o.avoided.map((a) => a.tag);
    expect(tags).toEqual(expect.arrayContaining(["citrus", "garlic", "onion"]));
    expect(o.intro).toMatch(/reflux/);
  });

  it("warns when the user adds a trigger back", () => {
    const r = resolver.resolve(catalog.recipe("r1"), RecipeVariant.empty("r1").withChoice("lime", 1));
    const o = advisor.observe(r, "ro");
    expect(o.present.map((p) => p.tag)).toContain("citrus");
    expect(o.avoided.map((p) => p.tag)).not.toContain("citrus");
    expect(advisor.hasIrritant(r)).toBe(true);
  });
});

describe("ShoppingListBuilder", () => {
  it("sums the same item across recipes and keeps different units apart", () => {
    const a = resolver.resolve(catalog.recipe("r3"), RecipeVariant.empty("r3"), 2); // yogurt 80 g
    const b = resolver.resolve(catalog.recipe("r4"), RecipeVariant.empty("r4"), 4); // yogurt 160 g
    const lines = builder.build([a, b], "en");
    const yogurt = lines.find((l) => l.key === "greek_yogurt")!;
    expect(yogurt.quantities).toEqual(["240 g"]);
    expect(yogurt.shelf).toMatch(/Joghurt/);
    expect(yogurt.usedIn).toHaveLength(2);
  });

  it("skips omitted items and tap water, includes custom ones", () => {
    const v = RecipeVariant.empty("r1").withCustom({ id: "c1", name: "Avocado", amount: 1, unit: "pc" });
    const lines = builder.build([resolver.resolve(catalog.recipe("r1"), v)], "en");
    expect(lines.some((l) => l.key === "lime")).toBe(false);
    expect(lines.some((l) => l.name === "Avocado")).toBe(true);
    const bread = builder.build([resolver.resolve(catalog.recipe("r12"), RecipeVariant.empty("r12"))], "en");
    expect(bread.some((l) => l.key === "water")).toBe(false);
  });

  it("puts pantry staples last", () => {
    const lines = builder.build([resolver.resolve(catalog.recipe("r4"), RecipeVariant.empty("r4"))], "en");
    const firstPantry = lines.findIndex((l) => l.pantry);
    expect(firstPantry).toBeGreaterThan(0);
    expect(lines.slice(firstPantry).every((l) => l.pantry)).toBe(true);
    expect(lines.find((l) => l.key === "salt")!.quantities).toEqual(["to taste"]);
  });
});

describe("MealPlan", () => {
  it("assigns, changes servings, toggles checks and is immutable", () => {
    const p0 = MealPlan.empty();
    const p1 = p0.assign(0, "r1", 2).assign(3, "r1", 4).withServings(3, 3).toggleChecked("salt");
    expect(p0.filledCount).toBe(0);
    expect(p1.slotsWith("r1")).toEqual([0, 3]);
    expect(p1.entry(3)!.servings).toBe(3);
    expect(p1.isChecked("salt")).toBe(true);
    expect(p1.toggleChecked("salt").isChecked("salt")).toBe(false);
    expect(() => p0.assign(21, "r1", 2)).toThrow(RangeError);
  });
});

describe("RecipeQuery", () => {
  const all = catalog.recipes.map((r) => resolver.resolve(r, RecipeVariant.empty(r.id)));
  const q = new RecipeQuery(catalog);
  it("finds by ingredient in either language, without diacritics", () => {
    expect(q.run(all, "iaurt", "all", "ro").length).toBeGreaterThan(3);
    expect(q.run(all, "marar", "all", "ro").length).toBeGreaterThan(0);
  });
  it("marks matches that come only from an alternative", () => {
    const m = q.run(all, "turkey steak", "all", "en");
    expect(m.map((x) => x.resolved.recipe.id)).toContain("r9");
    expect(m.find((x) => x.resolved.recipe.id === "r9")!.viaOption).toBe("turkey steak");
  });
  it("filters by category", () => {
    expect(q.run(all, "", "bread", "en").map((m) => m.resolved.recipe.id)).toEqual(["r11", "r12"]);
    expect(q.run(all, "", "veg", "en").map((m) => m.resolved.recipe.id)).toEqual(["r10"]);
    expect(q.run(all, "", "beef", "en").length).toBeGreaterThanOrEqual(3);
  });
});

describe("GlossaryLinker", () => {
  const g = new GlossaryLinker(catalog.glossary);
  it("links the first occurrence of a term, extending to the whole word", () => {
    const segs = g.link("Rumenește carnea, apoi rumenește iar.", "ro");
    const linked = segs.filter((s) => s.termId);
    expect(linked).toHaveLength(1);
    expect(linked[0].text).toBe("Rumenește");
    expect(segs.map((s) => s.text).join("")).toBe("Rumenește carnea, apoi rumenește iar.");
  });
  it("does not match inside other words", () => {
    expect(g.link("The interest rate", "en").some((s) => s.termId === "rest")).toBe(false);
  });

  it("keeps breakfast, lunch and dinner of one day apart", () => {
    const p = MealPlan.empty().assign(slotOf(1, 0), "r1", 2).assign(slotOf(1, 2), "r2", 3);
    expect(p.entry(slotOf(1, 1))).toBeNull();
    expect(p.entry(slotOf(1, 0))!.recipeId).toBe("r1");
    expect(p.slotsWith("r2")).toEqual([slotOf(1, 2)]);
    expect(p.filledCount).toBe(2);
  });

  it("moves a legacy one-dinner-per-day plan to the dinner slots", () => {
    const legacy = MealPlan.fromJSON({ entries: [{ recipeId: "r1", servings: 2 }, null, { recipeId: "r2", servings: 4 }, null, null, null, null], checked: {} });
    expect(legacy.entry(slotOf(0, 2))!.recipeId).toBe("r1");
    expect(legacy.entry(slotOf(2, 2))!.recipeId).toBe("r2");
    expect(legacy.entry(slotOf(0, 0))).toBeNull();
    expect(MealPlan.fromJSON(legacy.toJSON()).filledCount).toBe(2);
  });
});

describe("Week", () => {
  const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
  it("follows ISO 8601 around the new year", () => {
    expect(Week.of(d(2026, 12, 4)).key).toBe("2026-W49");
    expect(Week.of(d(2026, 12, 31)).key).toBe("2026-W53");
    expect(Week.of(d(2027, 1, 3)).key).toBe("2026-W53"); // a Sunday still belongs to the week it ends
    expect(Week.of(d(2027, 1, 4)).key).toBe("2027-W01");
    expect(Week.of(d(2024, 12, 30)).key).toBe("2025-W01");
  });
  it("starts on Monday and ends on Sunday", () => {
    const w = Week.of(d(2026, 12, 4));
    expect(w.day(0).getDay()).toBe(1);
    expect(w.day(6).getDay()).toBe(0);
    expect([w.day(0).getDate(), w.day(6).getDate()]).toEqual([30, 6]); // 30 Nov .. 6 Dec
    expect(w.day(6).getMonth()).toBe(11);
  });
  it("steps across year ends and parses its own keys", () => {
    expect(Week.parse("2026-W53")!.shift(1).key).toBe("2027-W01");
    expect(Week.parse("2027-W01")!.shift(-1).key).toBe("2026-W53");
    expect(Week.of(d(2026, 12, 4)).shift(0).equals(Week.parse("2026-W49")!)).toBe(true);
    expect(Week.parse("2025-W53")).toBeNull(); // 2025 has 52 weeks
    expect(Week.parse("junk")).toBeNull();
  });
});

describe("MealPlan shopping edits", () => {
  it("adds, removes, hides and overrides without touching the original", () => {
    const p0 = MealPlan.empty();
    const p1 = p0.addExtra({ id: "a", name: "  Milk ", quantity: "2 l" }).addExtra({ id: "b", name: "", quantity: "" }).hide("salt").withOverride("rice", " 1 kg ");
    expect(p0.extras).toHaveLength(0);
    expect(p1.extras).toEqual([{ id: "a", name: "Milk", quantity: "2 l" }]);
    expect(p1.isHidden("salt")).toBe(true);
    expect(p1.override("rice")).toBe("1 kg");
    expect(p1.withOverride("rice", " ").override("rice")).toBeUndefined();
    expect(p1.restoreHidden().hiddenCount).toBe(0);
  });
  it("forgets the tick of a removed extra, and keeps extras when the meals are cleared", () => {
    const p = MealPlan.empty().addExtra({ id: "a", name: "Milk", quantity: "" }).toggleChecked("extra:a").assign(0, "r1", 2);
    expect(p.removeExtra("a").isChecked("extra:a")).toBe(false);
    const cleared = p.clear();
    expect(cleared.filledCount).toBe(0);
    expect(cleared.extras).toHaveLength(1);
  });
  it("round-trips through JSON and reads plans saved before these fields existed", () => {
    const p = MealPlan.empty().addExtra({ id: "a", name: "Milk", quantity: "1" }).hide("x").withOverride("y", "z");
    const back = MealPlan.fromJSON(p.toJSON());
    expect(back.toJSON()).toEqual(p.toJSON());
    expect(MealPlan.fromJSON({ entries: [], checked: {} }).extras).toEqual([]);
  });
});

describe("copy week to next week", () => {
  const mk = (clock = new Date(2026, 11, 2).getTime()) => {
    const saved = new Map<string, MealPlan>();
    const store = { find: (w: Week) => saved.get(w.key) ?? null, legacy: () => null, save: (w: Week, p: MealPlan) => { saved.set(w.key, p); } };
    const svc = new PlanService(store, { notify() {} } as never, { now: () => clock } as never);
    return { svc, saved };
  };
  it("copies the meals, goes to next week and leaves this week untouched", () => {
    const { svc } = mk();
    const start = svc.week();
    svc.assign(0, "r1", 3); svc.toggleChecked("rice");
    expect(svc.nextWeekHasMeals()).toBe(false);
    svc.copyToNextWeek();
    expect(svc.week().equals(start.shift(1))).toBe(true);
    expect(svc.get().entry(0)).toEqual({ recipeId: "r1", servings: 3 });
    expect(svc.get().isChecked("rice")).toBe(false);
    svc.shift(-1);
    expect(svc.get().entry(0)?.recipeId).toBe("r1");
    expect(svc.get().isChecked("rice")).toBe(true);
  });
  it("replaces next week's meals but keeps its shopping edits, and later edits do not leak back", () => {
    const { svc } = mk();
    svc.shift(1); svc.assign(1, "r2", 2); svc.addExtra("Milk", "1 l"); svc.shift(-1);
    svc.assign(0, "r1", 2);
    expect(svc.nextWeekHasMeals()).toBe(true);
    svc.copyToNextWeek();
    expect(svc.get().entry(1)).toBeNull();
    expect(svc.get().entry(0)?.recipeId).toBe("r1");
    expect(svc.get().extras).toHaveLength(1);
    svc.setServings(0, 5); svc.shift(-1);
    expect(svc.get().entry(0)?.servings).toBe(2);
  });
});

describe("shopping list text", () => {
  it("leaves out ticked items (already at home or bought) unless asked, and keeps them ticked", async () => {
    const { compose } = await import("../src/composition");
    const { MemoryDocumentStore } = await import("../src/infrastructure/storage/MemoryDocumentStore");
    const { seedBundle } = await import("../src/infrastructure/seed/seedBundle");
    const s = await compose({ seed: seedBundle, store: new MemoryDocumentStore() });
    s.plan.assign(0, "r1", 2);
    s.plan.addExtra("Milk", "1 l");
    const all = s.shopping.lines("en");
    const first = all[0];
    expect(s.shopping.asText("en")).toContain(first.name);
    s.plan.toggleChecked(first.key);
    s.plan.toggleChecked("extra:" + s.plan.get().extras[0].id);
    const text = s.shopping.asText("en");
    expect(text).not.toContain(`- ${first.name}`);
    expect(text).not.toContain("Milk");
    expect(text.split("\n")).toHaveLength(all.length - 2);
    expect(s.shopping.asText("en", true).split("\n")).toHaveLength(all.length);
    expect(s.plan.get().isChecked(first.key)).toBe(true);
  });
});
