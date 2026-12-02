import type { Catalog } from "./Catalog";
import type { Lang } from "./Localized";
import type { ResolvedRecipe } from "./RecipeResolver";
import type { IrritantTag } from "./SeedTypes";

export interface DietaryObservation {
  intro: string;
  /** irritants the recipe avoids by default but you can add back */
  avoided: { tag: IrritantTag; items: string[]; note: string }[];
  /** irritants currently in your version (you chose them) */
  present: { tag: IrritantTag; items: string[]; note: string }[];
  tips: string[];
}

/**
 * Explains — never rewrites — how a recipe relates to acid reflux (GERD).
 * The seed data is already reflux-friendly by default; this class surfaces why
 * and warns when the user switches a trigger ingredient back in.
 */
export class DietaryAdvisor {
  constructor(private readonly catalog: Catalog) {}

  observe(r: ResolvedRecipe, lang: Lang): DietaryObservation {
    const d = this.catalog.dietary;
    const avoided = new Map<IrritantTag, Set<string>>();
    const present = new Map<IrritantTag, Set<string>>();
    const add = (m: Map<IrritantTag, Set<string>>, tag: IrritantTag, name: string) => {
      if (!m.has(tag)) m.set(tag, new Set());
      m.get(tag)!.add(name);
    };

    for (const ing of r.ingredients) {
      if (ing.irritant && ing.itemId) add(present, ing.irritant, this.catalog.itemName(ing.itemId, lang));
      ing.options.forEach((o, idx) => {
        if (idx === ing.optionIndex || !o.itemId) return;
        const tag = this.catalog.item(o.itemId).irritant;
        if (tag) add(avoided, tag, this.catalog.itemName(o.itemId, lang));
      });
    }
    for (const tag of present.keys()) avoided.delete(tag);

    const toList = (m: Map<IrritantTag, Set<string>>) =>
      [...m.entries()].map(([tag, items]) => ({ tag, items: [...items], note: d.tags[tag][lang] }));

    return { intro: d.intro[lang], avoided: toList(avoided), present: toList(present), tips: d.general.map((g) => g[lang]) };
  }

  /** Quick flag for recipe cards: does the current version contain a known trigger? */
  hasIrritant(r: ResolvedRecipe): boolean {
    return r.ingredients.some((i) => !!i.irritant && !i.omitted);
  }
}
