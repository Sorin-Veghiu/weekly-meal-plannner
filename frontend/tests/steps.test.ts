import { describe, expect, it } from "vitest";
import { LANGS } from "../src/domain/Localized";
import { RecipeVariant } from "../src/domain/RecipeVariant";
import { catalog, renderer, resolver } from "./helpers";

describe("StepRenderer", () => {
  it("renders every recipe × protein × side × language with no leftover tokens", () => {
    for (const recipe of catalog.recipes) {
      const proteins = recipe.protein?.options ?? [undefined];
      const sides = recipe.side?.options ?? [undefined];
      for (const p of proteins) for (const s of sides) for (const servings of [1, 2, 6]) {
        let v = RecipeVariant.empty(recipe.id);
        if (p) v = v.withProtein(p);
        if (s) v = v.withSide(s);
        const r = resolver.resolve(recipe, v, servings);
        for (const lang of LANGS) {
          const steps = renderer.render(r, lang);
          expect(steps.length, recipe.id).toBeGreaterThan(1);
          for (const st of steps) {
            const all = [st.title, st.text, st.done, st.why, st.safety].filter(Boolean).join(" ");
            expect(all, `${recipe.id} ${p} ${s} ${lang} ${st.key}`).not.toMatch(/[{}]|undefined|NaN/);
            expect(st.title.trim().length).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it("starts with a 'get ready' step listing every tool", () => {
    const r = resolver.resolve(catalog.recipe("r4"), RecipeVariant.empty("r4"));
    const [intro, ...rest] = renderer.render(r, "en");
    expect(intro.key).toBe("intro");
    for (const s of rest) for (const t of s.tools) expect(intro.tools).toContain(t);
    expect(intro.text).toContain("oven");
  });

  it("skips steps for left-out ingredients and shows them when chosen", () => {
    const recipe = catalog.recipe("r1");
    const without = renderer.render(resolver.resolve(recipe, RecipeVariant.empty("r1").withChoice("lime", 0, 1)), "en");
    expect(without.some((s) => /lime/i.test(s.title))).toBe(false);
    const withLime = renderer.render(resolver.resolve(recipe, RecipeVariant.empty("r1").withChoice("lime", 1)), "en");
    expect(withLime.some((s) => /lime/i.test(s.title))).toBe(true);
  });

  it("expands protein steps via the strategy and scales quantities in the text", () => {
    const r = resolver.resolve(catalog.recipe("r1"), RecipeVariant.empty("r1"), 4);
    const steps = renderer.render(r, "en");
    const cut = steps.find((s) => s.key === "p0")!;
    expect(cut.text).toContain("700 g chicken breast");
    const cook = steps.find((s) => s.key === "p1")!;
    expect(cook.text).toContain("2 batches");
    expect(cook.heat).toBe("medium-high");
  });

  it("computes rice water from the scaled rice amount", () => {
    const r = resolver.resolve(catalog.recipe("r3"), RecipeVariant.empty("r3").withSide("basmati_rice"), 4);
    const steps = renderer.render(r, "en");
    expect(steps.find((s) => s.key === "c0")!.text).toContain("300 g rice");
    expect(steps.find((s) => s.key === "c1")!.text).toContain("600 ml");
  });

  it("applies a user's step edit and keeps the original", () => {
    const v = RecipeVariant.empty("r1").withStepNote("s2", "Use frozen corn instead.");
    const st = renderer.render(resolver.resolve(catalog.recipe("r1"), v), "en").find((s) => s.key === "s2")!;
    expect(st.text).toBe("Use frozen corn instead.");
    expect(st.edited).toBe(true);
    expect(st.originalText).toContain("corn");
  });

  it("joins lists naturally and drops omitted items", () => {
    const v = RecipeVariant.empty("r1").withChoice("onion", 1);
    const toss = renderer.render(resolver.resolve(catalog.recipe("r1"), v), "en").find((s) => /Toss/.test(s.title))!;
    expect(toss.text).toMatch(/white cabbage, canned sweetcorn, chicken breast and parsley/);
  });
});

describe("ingredient prep and pan oil", () => {
  it("describes how to prep the chosen vegetable only", () => {
    const r = resolver.resolve(catalog.recipe("r2"), RecipeVariant.empty("r2").withChoice("veg", 1), 2);
    const step = renderer.render(r, "en").find((s) => s.title.startsWith("Prep"))!;
    expect(step.text).toContain("Wash the lettuce leaf by leaf");
    expect(step.text).not.toMatch(/carrot|tomato/i);
  });

  it("lists the pan oil when the recipe has no oil of its own", () => {
    const r = resolver.resolve(catalog.recipe("r2"), RecipeVariant.empty("r2"), 4);
    const oil = r.ingredients.find((i) => i.slot === "panOil");
    expect(oil?.quantity.format("en")).toBe("2 tsp");
    const r4 = resolver.resolve(catalog.recipe("r4"), RecipeVariant.empty("r4"));
    expect(r4.ingredients.some((i) => i.slot === "panOil")).toBe(false);
  });
});
