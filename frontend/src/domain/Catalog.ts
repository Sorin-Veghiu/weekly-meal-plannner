import type { Lang, Localized } from "./Localized";
import type { GlossarySeed, ItemSeed, SeedBundle, SideDishSeed, DietarySeed } from "./SeedTypes";
import { Recipe } from "./Recipe";

/**
 * Read-only reference data (ingredients, recipes, tools, glossary).
 * Single responsibility: lookups. No user state lives here.
 */
export class Catalog {
  readonly recipes: readonly Recipe[];
  private readonly recipeIndex: Map<string, Recipe>;

  constructor(private readonly seed: SeedBundle) {
    this.recipes = seed.recipes.map((r) => new Recipe(r));
    this.recipeIndex = new Map(this.recipes.map((r) => [r.id, r]));
  }

  recipe(id: string): Recipe {
    const r = this.recipeIndex.get(id);
    if (!r) throw new Error(`Unknown recipe ${id}`);
    return r;
  }

  hasRecipe(id: string): boolean {
    return this.recipeIndex.has(id);
  }

  item(id: string): ItemSeed {
    const i = this.seed.items[id];
    if (!i) throw new Error(`Unknown item ${id}`);
    return i;
  }

  hasItem(id: string): boolean {
    return id in this.seed.items;
  }

  itemName(id: string, lang: Lang): string {
    return this.item(id).name[lang];
  }

  tool(id: string): Localized {
    return this.seed.tools[id] ?? { ro: id, en: id };
  }

  get glossary(): readonly GlossarySeed[] {
    return this.seed.glossary;
  }

  sideDish(id: string): SideDishSeed | undefined {
    return this.seed.sideDishes[id];
  }

  get dietary(): DietarySeed {
    return this.seed.dietary;
  }
}
