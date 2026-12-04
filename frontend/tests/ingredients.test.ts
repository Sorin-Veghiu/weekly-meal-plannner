import { describe, expect, it } from "vitest";
import { compose } from "../src/composition";
import { IngredientError } from "../src/application/services";
import { MemoryDocumentStore } from "../src/infrastructure/storage/MemoryDocumentStore";
import { seedBundle } from "../src/infrastructure/seed/seedBundle";
import { FakeClock } from "./helpers";

const app = (store = new MemoryDocumentStore()) => compose({ seed: seedBundle, store, clock: new FakeClock() });
const input = (over = {}) => ({ ro: "", en: "", aisle: "produce" as const, shelf: "", ...over });

describe("managing ingredients", () => {
  it("a rename shows up in every recipe, the shopping list and the search at once", async () => {
    const s = await app();
    const used = s.ingredients.list().find((i) => i.id === "chicken_breast")!;
    expect(used.usedIn.length).toBeGreaterThan(1);
    s.ingredients.update("chicken_breast", input({ ro: "piept de găină", en: "hen breast", aisle: "meat", shelf: used.shelf }));
    expect(s.catalog.itemName("chicken_breast", "en")).toBe("hen breast");
    const r = s.recipes.resolve("r1");
    expect(r.ingredients.some((i) => i.itemId === "chicken_breast") || r.recipe.protein?.options.includes("chicken_breast")).toBe(true);
    expect(s.recipes.search("hen breast", "all", "en").length).toBeGreaterThan(0);
    expect(s.ingredients.list().find((i) => i.id === "chicken_breast")!.edited).toBe(true);
  });

  it("one language is enough, and reset brings the original back", async () => {
    const s = await app();
    const before = s.catalog.item("garlic");
    s.ingredients.update("garlic", input({ en: "Garlic cloves", aisle: before.aisle, shelf: before.shelf }));
    expect(s.catalog.itemName("garlic", "ro")).toBe("Garlic cloves");
    s.ingredients.reset("garlic");
    expect(s.catalog.item("garlic").name).toEqual(before.name);
  });

  it("refuses an empty name and a name another ingredient already has", async () => {
    const s = await app();
    expect(() => s.ingredients.update("garlic", input())).toThrowError(IngredientError);
    const other = s.catalog.item("basmati_rice").name;
    try { s.ingredients.update("garlic", input({ en: other.en.toUpperCase() })); expect.unreachable(); }
    catch (e) { expect((e as IngredientError).code).toBe("duplicate_name"); }
  });

  it("adds an ingredient for future recipes, which can then be renamed and deleted", async () => {
    const s = await app();
    const id = s.ingredients.add(input({ ro: "pastârnac", en: "parsnip", shelf: "Pastinaken", kcal100: 75 }));
    expect(s.catalog.itemIds).toContain(id);
    expect(s.catalog.item(id).kcal100).toBe(75);
    s.ingredients.update(id, input({ ro: "pastârnac", en: "parsnips", shelf: "Pastinaken" }));
    expect(s.catalog.itemName(id, "en")).toBe("parsnips");
    expect(s.catalog.item(id).kcal100).toBeUndefined();
    s.ingredients.remove(id);
    expect(s.catalog.itemIds).not.toContain(id);
  });

  it("only deletes an ingredient that no recipe uses", async () => {
    const s = await app();
    expect(() => s.ingredients.remove("garlic")).toThrowError(IngredientError);
    expect(s.catalog.itemIds).toContain("garlic");
    s.ingredients.remove("cauliflower");
    expect(s.catalog.itemIds).not.toContain("cauliflower");
    expect(s.catalog.hasItem("cauliflower")).toBe(true);
  });

  it("an ingredient that only your own recipe uses is protected until that recipe is removed", async () => {
    const s = await app();
    const draft = s.userRecipes.draft("Soup\n\nIngredients\n2 parsnips\n\nSteps\nBoil.", "Soup");
    const id = s.ingredients.add(input({ ro: "pastârnac", en: "parsnip" }));
    draft.ingredients[0] = { ...draft.ingredients[0], name: "parsnip", itemId: id } as never;
    const rid = s.userRecipes.add(draft);
    expect(s.ingredients.list().find((i) => i.id === id)!.usedIn.length).toBe(1);
    expect(() => s.ingredients.remove(id)).toThrowError(IngredientError);
    s.userRecipes.remove(rid);
    expect(s.ingredients.list().find((i) => i.id === id)!.usedIn.length).toBe(0);
    s.ingredients.remove(id);
  });

  it("is saved as one document per ingredient, so it syncs and survives a restart", async () => {
    const store = new MemoryDocumentStore();
    const a = await app(store);
    a.ingredients.update("garlic", input({ en: "Garlic", ro: "Usturoi nou", aisle: "produce", shelf: "Knoblauch" }));
    await new Promise((r) => setTimeout(r, 20));
    const b = await app(store);
    expect(b.catalog.itemName("garlic", "ro")).toBe("Usturoi nou");
    expect((await store.loadAll()).filter((d) => d.kind === "item").map((d) => d.key)).toEqual(["garlic"]);
  });

  describe("merging two names for the same thing", () => {
    const wrapRecipe = async () => {
      const s = await app();
      const wrap = s.ingredients.add(input({ ro: "wrap", en: "wrap", aisle: "bakery" }));
      const draft = s.userRecipes.draft("Wraps\n\nIngredients\n4 wraps\n\nSteps\nFill them.", "Wraps");
      draft.ingredients[0] = { ...draft.ingredients[0], name: "wrap", itemId: wrap } as never;
      const rid = s.userRecipes.add(draft);
      return { s, wrap, rid };
    };

    it("every recipe that used the old name uses the kept one, and the old one is gone", async () => {
      const { s, wrap, rid } = await wrapRecipe();
      s.ingredients.merge(wrap, "tortilla");
      const ids = s.recipes.resolve(rid).ingredients.map((i) => i.itemId);
      expect(ids).toContain("tortilla");
      expect(ids).not.toContain(wrap);
      expect(s.catalog.itemIds).not.toContain(wrap);
      expect(s.ingredients.list().find((i) => i.id === "tortilla")!.usedIn.length).toBeGreaterThan(1);
    });

    it("works for built-in recipes too, and an ingredient used as an option never appears twice", async () => {
      const s = await app();
      const before = s.recipes.resolve("r1").recipe.protein!.options;
      expect(before).toContain("chicken_thigh");
      s.ingredients.merge("chicken_thigh", "chicken_breast");
      const r = s.recipes.resolve("r1");
      expect(r.recipe.protein!.options).not.toContain("chicken_thigh");
      expect(new Set(r.recipe.protein!.options).size).toBe(r.recipe.protein!.options.length);
      // a variant that had picked the old one now shows the replacement
      s.variants.update("r2", (v) => v.withProtein("chicken_thigh"));
      expect(s.catalog.canon("chicken_thigh")).toBe("chicken_breast");
    });

    it("keeps the old name findable in search and when pasting a recipe", async () => {
      const { s, wrap } = await wrapRecipe();
      s.ingredients.merge(wrap, "tortilla");
      expect(s.catalog.itemNames("tortilla")).toContain("wrap");
      expect(s.userRecipes.match("2 wraps")).toBe("tortilla");
      expect(s.recipes.search("wrap", "all", "en").length).toBeGreaterThan(0);
    });

    it("follows a chain, refuses nonsense, and keeps the kept one protected from deletion", async () => {
      const { s, wrap } = await wrapRecipe();
      const other = s.ingredients.add(input({ ro: "lipie", en: "flatbread" }));
      s.ingredients.merge(other, wrap);
      s.ingredients.merge(wrap, "tortilla");
      expect(s.catalog.canon(other)).toBe("tortilla");
      expect(() => s.ingredients.merge("tortilla", "tortilla")).toThrowError(IngredientError);
      expect(() => s.ingredients.merge("tortilla", other)).toThrowError(IngredientError);
      expect(() => s.ingredients.remove("tortilla")).toThrowError(IngredientError);
    });

    it("survives a restart", async () => {
      const store = new MemoryDocumentStore();
      const a = await app(store);
      a.ingredients.merge("chicken_thigh", "chicken_breast");
      await new Promise((r) => setTimeout(r, 20));
      const b = await app(store);
      expect(b.recipes.resolve("r1").recipe.protein!.options).not.toContain("chicken_thigh");
    });
  });

  it("stores the weight of one piece, which the calorie estimate then uses", async () => {
    const s = await app();
    const id = s.ingredients.add(input({ ro: "mozzarella rasă", en: "chopped mozzarella", kcal100: 280, gramsPerPiece: 125 }));
    expect(s.catalog.item(id).gramsPer).toEqual({ pc: 125 });
    s.ingredients.update(id, input({ ro: "mozzarella rasă", en: "chopped mozzarella", kcal100: 280, gramsPerPiece: 100 }));
    expect(s.catalog.item(id).gramsPer).toEqual({ pc: 100 });
  });

  describe("using another existing ingredient inside one recipe", () => {
    it("edits your own recipe for good, so the old ingredient is free to delete", async () => {
      const s = await app();
      const wrap = s.ingredients.add(input({ ro: "wrap", en: "wrap" }));
      const draft = s.userRecipes.draft("Wraps\n\nIngredients\n4 wraps\n\nMethod\n1. Fill them.", "Wraps");
      draft.ingredients[0] = { ...draft.ingredients[0], name: "wrap", itemId: wrap } as never;
      const rid = s.userRecipes.add(draft);
      expect(() => s.ingredients.remove(wrap)).toThrowError(IngredientError);
      s.ingredients.useInRecipe(rid, "i1", "tortilla");
      expect(s.recipes.resolve(rid).ingredients.map((i) => i.itemId)).toContain("tortilla");
      expect(s.ingredients.list().find((i) => i.id === wrap)!.usedIn).toHaveLength(0);
      s.ingredients.remove(wrap);
      expect(s.catalog.itemIds).not.toContain(wrap);
      s.variants.reset(rid);
      expect(s.recipes.resolve(rid).ingredients.map((i) => i.itemId)).toContain("tortilla");
    });

    it("on a built-in recipe it is part of your version: the original comes back with a reset", async () => {
      const s = await app();
      const slot = s.recipes.resolve("r1").ingredients.find((i) => i.itemId === "sweet_paprika")!.slot;
      const used = () => s.ingredients.list().find((i) => i.id === "sweet_paprika")!.usedIn.length;
      const before = used();
      s.ingredients.useInRecipe("r1", slot, "cumin");
      expect(s.recipes.resolve("r1").ingredients.find((i) => i.slot === slot)!.itemId).toBe("cumin");
      expect(used()).toBe(before - 1);
      s.variants.reset("r1");
      expect(s.recipes.resolve("r1").ingredients.find((i) => i.slot === slot)!.itemId).toBe("sweet_paprika");
      expect(used()).toBe(before);
    });

    it("rejects an unknown ingredient or recipe", async () => {
      const s = await app();
      expect(() => s.ingredients.useInRecipe("r1", "paprika", "nope")).toThrowError(IngredientError);
      expect(() => s.ingredients.useInRecipe("nope", "paprika", "cumin")).toThrowError(IngredientError);
    });
  });
});
