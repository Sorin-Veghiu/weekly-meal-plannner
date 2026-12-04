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
});
