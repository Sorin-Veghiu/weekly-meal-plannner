import type { Catalog } from "./Catalog";
import type { Lang } from "./Localized";
import type { ResolvedRecipe } from "./RecipeResolver";

export type RecipeFilter = "all" | "fav" | "chicken" | "beef" | "pork" | "veg" | "bread" | "mine";

export interface RecipeMatch {
  resolved: ResolvedRecipe;
  /** set when the search term matches only an alternative, not the current version */
  viaOption?: string;
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Search by ingredient (in either language) plus category filters. */
export class RecipeQuery {
  constructor(private readonly catalog: Catalog) {}

  run(all: readonly ResolvedRecipe[], text: string, filter: RecipeFilter, lang: Lang): RecipeMatch[] {
    const q = norm(text.trim());
    const out: RecipeMatch[] = [];
    for (const r of all) {
      if (!this.passesFilter(r, filter)) continue;
      if (!q) { out.push({ resolved: r }); continue; }
      const current = [r.recipe.title.ro, r.recipe.title.en,
        ...r.ingredients.flatMap((i) => (i.itemId ? [this.catalog.itemName(i.itemId, "ro"), this.catalog.itemName(i.itemId, "en")] : i.customName ? [i.customName] : []))];
      if (current.some((s) => norm(s).includes(q))) { out.push({ resolved: r }); continue; }
      const alt = this.alternativeIds(r).find((id) => norm(`${this.catalog.itemName(id, "ro")} ${this.catalog.itemName(id, "en")}`).includes(q));
      if (alt) out.push({ resolved: r, viaOption: this.catalog.itemName(alt, lang) });
    }
    return out;
  }

  private alternativeIds(r: ResolvedRecipe): string[] {
    const ids = [...(r.recipe.protein?.options ?? []), ...(r.recipe.side?.options ?? []).filter((s) => s !== "none")];
    for (const s of r.recipe.slots) for (const o of s.options) if (o.itemId) ids.push(o.itemId);
    return ids;
  }

  private passesFilter(r: ResolvedRecipe, f: RecipeFilter): boolean {
    switch (f) {
      case "all": return true;
      case "fav": return r.recipe.isFavourite;
      case "bread": return r.recipe.isBread;
      case "mine": return r.recipe.isUser;
      case "veg": return !r.recipe.protein && !r.recipe.isBread && !r.recipe.isUser;
      default: return (r.recipe.protein?.options ?? []).some((id) => this.catalog.item(id).protein?.category === f);
    }
  }
}
