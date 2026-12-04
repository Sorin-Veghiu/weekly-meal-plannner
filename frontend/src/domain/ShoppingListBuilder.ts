import type { Catalog } from "./Catalog";
import type { Lang } from "./Localized";
import type { Quantity } from "./Quantity";
import type { ResolvedRecipe } from "./RecipeResolver";
import type { Aisle } from "./SeedTypes";
import type { ShelfNameResolver } from "./ShelfNameResolver";

export interface ShoppingLine {
  /** stable key used to tick an item off */
  key: string;
  name: string;
  shelf: string;
  aisle: Aisle | "other";
  /** quantities that could not be summed stay separate: "200 g + 1 handful" */
  quantities: string[];
  /** true for things most kitchens already have (salt, spices, oil) */
  pantry: boolean;
  usedIn: string[];
  /** added by hand, not computed from a recipe */
  extra?: boolean;
  /** quantity typed by the user over the computed one */
  edited?: boolean;
}

const AISLE_ORDER: (Aisle | "other")[] = ["produce", "meat", "deli", "dairy", "bakery", "frozen", "pantry", "other"];

/** Aggregates the ingredients of several resolved recipes into one shopping list. */
export class ShoppingListBuilder {
  constructor(private readonly catalog: Catalog, private readonly shelves: ShelfNameResolver) {}

  build(recipes: readonly ResolvedRecipe[], lang: Lang): ShoppingLine[] {
    const lines = new Map<string, { line: ShoppingLine; qty: Quantity[]; toTaste: boolean }>();

    for (const r of recipes) {
      for (const ing of r.ingredients) {
        if (ing.omitted) continue;
        let key: string, name: string, aisle: ShoppingLine["aisle"], shelf = "";
        if (ing.custom) {
          key = `custom:${(ing.customName ?? "").trim().toLowerCase()}`;
          name = ing.customName ?? "";
          aisle = "other";
        } else {
          const item = this.catalog.item(ing.itemId!);
          if (item.aisle === "none") continue; // tap water etc.
          key = ing.itemId!;
          name = item.name[lang];
          aisle = item.aisle;
          shelf = this.shelves.shelfName(ing.itemId);
        }
        let entry = lines.get(key);
        if (!entry) {
          entry = { line: { key, name, shelf, aisle, quantities: [], pantry: false, usedIn: [] }, qty: [], toTaste: false };
          lines.set(key, entry);
        }
        const title = r.recipe.title[lang];
        if (!entry.line.usedIn.includes(title)) entry.line.usedIn.push(title);
        if (ing.quantity.isToTaste) { entry.toTaste = true; continue; }
        const same = entry.qty.findIndex((q) => q.canAdd(ing.quantity));
        if (same >= 0) entry.qty[same] = entry.qty[same].add(ing.quantity);
        else entry.qty.push(ing.quantity);
      }
    }

    return [...lines.values()]
      .map(({ line, qty, toTaste }) => ({
        ...line,
        quantities: qty.length ? qty.map((q) => q.format(lang)) : [toTaste ? (lang === "ro" ? "după gust" : "to taste") : ""],
        pantry: line.aisle === "pantry" && (toTaste || qty.every((q) => q.unit === "tsp" || q.unit === "pinch" || q.unit === "ml"))
      }))
      .sort((a, b) => Number(a.pantry) - Number(b.pantry) || AISLE_ORDER.indexOf(a.aisle) - AISLE_ORDER.indexOf(b.aisle) || a.name.localeCompare(b.name, lang));
  }
}
