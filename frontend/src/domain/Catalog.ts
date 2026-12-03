import type { Lang, Localized } from "./Localized";
import type { GlossarySeed, ItemSeed, SeedBundle, SideDishSeed, DietarySeed } from "./SeedTypes";
import { Recipe } from "./Recipe";
import type { UserRecipeDoc, UserRecipeSource } from "./UserRecipe";

interface UserView {
  source: readonly UserRecipeDoc[];
  recipes: Recipe[];
  items: Record<string, ItemSeed>;
}

/**
 * Reference data (ingredients, recipes, tools, glossary): the built-in seed plus any
 * recipes the user pasted in. Single responsibility: lookups. No user *preferences* live here.
 */
export class Catalog {
  private readonly seedRecipes: readonly Recipe[];
  private readonly seedIndex: Map<string, Recipe>;
  private view: UserView = { source: [], recipes: [], items: {} };
  private readonly recipeCache = new WeakMap<object, Recipe>();

  constructor(private readonly seed: SeedBundle, private readonly user?: UserRecipeSource) {
    this.seedRecipes = seed.recipes.map((r) => new Recipe(r));
    this.seedIndex = new Map(this.seedRecipes.map((r) => [r.id, r]));
  }

  private userView(): UserView {
    const source = this.user?.all() ?? [];
    if (source === this.view.source) return this.view;
    const live = source.filter((d) => !d.deleted && !this.seedIndex.has(d.recipe.id));
    const recipes = live.map((d) => {
      let r = this.recipeCache.get(d.recipe);
      if (!r) { r = new Recipe(d.recipe); this.recipeCache.set(d.recipe, r); }
      return r;
    });
    const items: Record<string, ItemSeed> = {};
    for (const d of live) Object.assign(items, d.items);
    this.view = { source, recipes, items };
    return this.view;
  }

  get recipes(): readonly Recipe[] {
    const u = this.userView().recipes;
    return u.length ? [...this.seedRecipes, ...u] : this.seedRecipes;
  }

  recipe(id: string): Recipe {
    const r = this.seedIndex.get(id) ?? this.userView().recipes.find((x) => x.id === id);
    if (!r) throw new Error(`Unknown recipe ${id}`);
    return r;
  }

  hasRecipe(id: string): boolean {
    return this.seedIndex.has(id) || this.userView().recipes.some((x) => x.id === id);
  }

  item(id: string): ItemSeed {
    const i = this.seed.items[id] ?? this.userView().items[id];
    if (!i) throw new Error(`Unknown item ${id}`);
    return i;
  }

  hasItem(id: string): boolean {
    return id in this.seed.items || id in this.userView().items;
  }

  /** Every ingredient the app knows, built-in first. */
  get itemIds(): string[] {
    return [...Object.keys(this.seed.items), ...Object.keys(this.userView().items)];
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
