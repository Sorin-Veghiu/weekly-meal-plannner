import { describe, expect, it } from "vitest";
import { compose } from "../src/composition";
import { RecipeTextParser } from "../src/domain/RecipeTextParser";
import { MemoryDocumentStore } from "../src/infrastructure/storage/MemoryDocumentStore";
import { seedBundle } from "../src/infrastructure/seed/seedBundle";

const EN = `Lemon-free Chicken Rice Bowl
Serves 3
Prep time: 10 min
Cook time: 25 minutes

Ingredients
- 300 g chicken breast, diced
- 1 1/2 cups basmati rice
- 2 tbsp olive oil
- ½ tsp salt
- 1 clove garlic, minced
- Fresh dragonfruit, to taste

Instructions
1. Rinse the rice until the water runs clear.
2. Heat the oil in a pan on medium heat. Add the chicken and cook for 8-10 minutes, turning once.
Keep an eye on it so it does not burn.
3. Simmer the rice with 3 cups water for 15 minutes.
Notes
This is a note that must be ignored.`;

const RO = `Orez cu pui la tigaie
Porții: 2
Ingrediente:
200 g piept de pui
2 linguri ulei de măsline
1 cățel de usturoi
sare după gust
Mod de preparare:
Spală orezul. Pune-l la fiert 12 minute.
Prăjește puiul 6 minute pe fiecare parte.`;

describe("RecipeTextParser", () => {
  const p = new RecipeTextParser();

  it("reads an English recipe with headings", () => {
    const r = p.parse(EN);
    expect(r.title).toBe("Lemon-free Chicken Rice Bowl");
    expect(r.servings).toBe(3);
    expect(r.minutes).toBe(35);
    expect(r.ingredients.map((i) => [i.amount, i.unit, i.name])).toEqual([
      [300, "g", "chicken breast"],
      [360, "ml", "basmati rice"],
      [2, "tbsp", "olive oil"],
      [0.5, "tsp", "salt"],
      [1, "clove", "garlic"],
      [null, null, "Fresh dragonfruit"]
    ]);
    expect(r.steps).toHaveLength(3);
    expect(r.steps[1]).toContain("Keep an eye on it");
    expect(r.steps.join(" ")).not.toContain("must be ignored");
  });

  it("reads a Romanian recipe", () => {
    const r = p.parse(RO);
    expect(r.title).toBe("Orez cu pui la tigaie");
    expect(r.servings).toBe(2);
    expect(r.ingredients.map((i) => [i.amount, i.unit, i.name])).toEqual([
      [200, "g", "piept de pui"], [2, "tbsp", "ulei de măsline"], [1, "clove", "usturoi"], [null, null, "sare"]
    ]);
    expect(r.steps).toHaveLength(2);
  });

  it("guesses sections when there are no headings", () => {
    const r = p.parse("Quick eggs\n2 eggs\n1 tbsp butter\nMelt the butter in a pan over low heat for 1 minute.\nCrack the eggs in and stir gently until set.");
    expect(r.ingredients.map((i) => i.name)).toEqual(["eggs", "butter"]);
    expect(r.steps).toHaveLength(2);
  });

  it("strips braces so pasted text cannot collide with step tokens", () => {
    expect(p.parse("T\nIngredients\n1 egg\nMethod\nUse {protein} here.").steps[0]).toBe("Use protein here.");
  });
});

describe("pasted recipes in the composed app", () => {
  it("become normal recipes: scale, swap, shop, survive a restart and delete", async () => {
    const store = new MemoryDocumentStore();
    const app = await compose({ seed: seedBundle, store });
    const before = app.catalog.recipes.length;

    const draft = app.userRecipes.draft(EN, "x");
    expect(draft.ingredients[0].itemId).toBe("chicken_breast"); // matched to the catalog
    expect(draft.ingredients[5].itemId).toBeNull();               // own ingredient
    expect(draft.steps[1].timer).toBe(10);
    const id = app.userRecipes.add(draft);

    expect(app.catalog.recipes).toHaveLength(before + 1);
    const r4 = app.recipes.resolve(id, 6);
    expect(r4.servings).toBe(6);
    expect(r4.ingredients.find((i) => i.slot === "i1")!.quantity.amount).toBe(600); // 300 g for 3 -> 600 g for 6
    expect(app.recipes.observation(r4, "en").present.map((p) => p.tag)).toContain("garlic");
    const steps = app.recipes.steps(r4, "en");
    expect(steps).toHaveLength(4); // 3 pasted steps + the "get ready" intro
    expect(steps[2].timerMin).toBe(10);

    app.plan.assign(0, id, 2);
    const lines = app.shopping.lines("en");
    expect(lines.some((l) => /dragonfruit/i.test(l.name))).toBe(true);

    await new Promise((r) => setTimeout(r, 10));
    const again = await compose({ seed: seedBundle, store });
    expect(again.catalog.hasRecipe(id)).toBe(true);
    expect(again.catalog.recipe(id).isUser).toBe(true);

    again.userRecipes.remove(id);
    expect(again.catalog.hasRecipe(id)).toBe(false);
    expect(again.catalog.recipes).toHaveLength(before);
  });
});
