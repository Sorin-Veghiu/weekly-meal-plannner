import type { Lang, Localized } from "./Localized";
import type { GlossarySeed, ItemSeed, SeedBundle, SideDishSeed, DietarySeed } from "./SeedTypes";
import { Recipe } from "./Recipe";
import type { UserRecipeDoc, UserRecipeSource } from "./UserRecipe";
import type { ItemDoc, ItemDocSource } from "./ItemDoc";

const NO_DOCS: ReadonlyMap<string, ItemDoc> = new Map();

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
  private seedRecipes: readonly Recipe[] = [];
  private seedIndex = new Map<string, Recipe>();
  private view: UserView | null = null;
  private recipeCache = new WeakMap<object, Recipe>();
  /** which ingredients were merged into which; recipes are rebuilt only when this changes */
  private aliasSig: string | null = null;
  private aliasFor: ReadonlyMap<string, ItemDoc> | null = null;

  private merged = new Map<string, ItemSeed>();
  private mergedFor: { docs: ReadonlyMap<string, ItemDoc>; view: UserView } | null = null;

  constructor(private readonly seed: SeedBundle, private readonly user?: UserRecipeSource, private readonly edits?: ItemDocSource) {}

  /** The ingredient that replaced this one (itself when it was never merged). */
  canon(id: string): string {
    const docs = this.docs();
    let cur = id;
    for (let i = 0; i < 10; i++) {
      const to = docs.get(cur)?.mergedInto;
      if (!to) return cur;
      cur = to;
    }
    return cur;
  }

  private refreshRecipes(): void {
    const docs = this.docs();
    if (this.aliasFor === docs) return;
    this.aliasFor = docs;
    const sig = [...docs].filter(([, d]) => d.mergedInto).map(([id, d]) => `${id}>${d.mergedInto}`).sort().join("|");
    if (sig === this.aliasSig) return;
    this.aliasSig = sig;
    const canon = (id: string) => this.canon(id);
    this.seedRecipes = this.seed.recipes.map((r) => new Recipe(r, canon));
    this.seedIndex = new Map(this.seedRecipes.map((r) => [r.id, r]));
    this.recipeCache = new WeakMap();
    this.view = null;
  }

  private userView(): UserView {
    this.refreshRecipes();
    const source = this.user?.all() ?? [];
    if (this.view && source === this.view.source) return this.view;
    const live = source.filter((d) => !d.deleted && !this.seedIndex.has(d.recipe.id));
    const recipes = live.map((d) => {
      let r = this.recipeCache.get(d.recipe);
      if (!r) { r = new Recipe(d.recipe, (id) => this.canon(id)); this.recipeCache.set(d.recipe, r); }
      return r;
    });
    const items: Record<string, ItemSeed> = {};
    for (const d of live) Object.assign(items, d.items);
    this.view = { source, recipes, items };
    return this.view;
  }

  get recipes(): readonly Recipe[] {
    this.refreshRecipes();
    const u = this.userView().recipes;
    return u.length ? [...this.seedRecipes, ...u] : this.seedRecipes;
  }

  recipe(id: string): Recipe {
    this.refreshRecipes();
    const r = this.seedIndex.get(id) ?? this.userView().recipes.find((x) => x.id === id);
    if (!r) throw new Error(`Unknown recipe ${id}`);
    return r;
  }

  hasRecipe(id: string): boolean {
    this.refreshRecipes();
    return this.seedIndex.has(id) || this.userView().recipes.some((x) => x.id === id);
  }

  private docs(): ReadonlyMap<string, ItemDoc> { return this.edits?.all() ?? NO_DOCS; }

  private base(id: string): ItemSeed | undefined {
    return this.seed.items[id] ?? this.userView().items[id] ?? this.docs().get(id)?.created;
  }

  /** The ingredient as it is now: as built (or as first pasted), with the person's changes laid over it. */
  item(id: string): ItemSeed {
    id = this.canon(id);
    const docs = this.docs(), view = this.userView();
    if (this.mergedFor?.docs !== docs || this.mergedFor.view !== view) { this.merged = new Map(); this.mergedFor = { docs, view }; }
    const hit = this.merged.get(id);
    if (hit) return hit;
    const base = this.base(id);
    if (!base) throw new Error(`Unknown item ${id}`);
    const patch = docs.get(id)?.patch;
    const out = patch ? { ...base, ...patch } : base;
    this.merged.set(id, out);
    return out;
  }

  /** Known by id, including ones the person has since deleted (an old plan may still mention them). */
  hasItem(id: string): boolean { return this.base(id) !== undefined; }

  /** Is this one of the ingredients the app was built with? */
  isBuiltIn(id: string): boolean { return id in this.seed.items; }

  /** Every ingredient on offer: built-in, pasted-in and added by hand, minus the deleted ones. */
  get itemIds(): string[] {
    const docs = this.docs();
    const ids = new Set([...Object.keys(this.seed.items), ...Object.keys(this.userView().items), ...[...docs].filter(([, d]) => d.created).map(([id]) => id)]);
    return [...ids].filter((id) => !docs.get(id)?.deleted);
  }

  /** The recipes that use this ingredient anywhere: as an ingredient, an alternative, a protein or a side. */
  usage(id: string, swapOf?: (recipeId: string, slot: string) => string | undefined): Recipe[] {
    return this.recipes.filter((r) =>
      // a slot you replaced in your version of the recipe uses the replacement, not what the recipe lists
      r.slots.some((sl) => { const sw = swapOf?.(r.id, sl.slot); return sw ? this.canon(sw) === id : sl.options.some((o) => o.itemId === id); }) ||
      (r.protein?.options.includes(id) ?? false) || (r.side?.options.includes(id) ?? false));
  }

  /** Every name it goes by: Romanian, English, and the names of ingredients merged into it. */
  itemNames(id: string): string[] {
    const i = this.item(id);
    return [i.name.ro, i.name.en, ...(i.aka ?? [])];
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
