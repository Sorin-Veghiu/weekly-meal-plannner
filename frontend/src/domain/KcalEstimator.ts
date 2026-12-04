import type { Catalog } from "./Catalog";
import type { ResolvedIngredient, ResolvedRecipe } from "./RecipeResolver";
import type { Unit } from "./Quantity";

/** Used only when an ingredient has no weight of its own for these everyday spoon measures. */
const SPOON_GRAMS: Partial<Record<Unit, number>> = { tsp: 5, tbsp: 15, pinch: 0.4 };

export interface UnknownIngredient {
  readonly slot: string;
  /** which number is missing: calories per 100 g, or what the written amount weighs */
  readonly missing: "kcal" | "weight";
}

export interface KcalEstimate {
  /** calories per serving from the ingredients whose calories are known */
  readonly perServing: number;
  readonly unknown: readonly UnknownIngredient[];
  /** how many ingredients contributed */
  readonly counted: number;
}

/**
 * Adds up calories from per-ingredient figures. It never invents a number: an ingredient without
 * calories (or without a weight for its unit) is reported as unknown so the total can be shown as incomplete.
 */
export class KcalEstimator {
  constructor(private readonly catalog: Catalog) {}

  estimate(r: ResolvedRecipe): KcalEstimate {
    let total = 0, counted = 0;
    const unknown: UnknownIngredient[] = [];
    for (const ing of r.ingredients) {
      if (ing.omitted || ing.quantity.isToTaste) continue;
      const kcal = this.kcalOf(ing);
      if (typeof kcal === "number") { total += kcal; counted++; } else unknown.push({ slot: ing.slot, missing: kcal });
    }
    return { perServing: total / r.servings, unknown, counted };
  }

  /** Total calories of one ingredient line, or what is missing to work it out. */
  kcalOf(ing: ResolvedIngredient): number | "kcal" | "weight" {
    const item = ing.itemId ? this.catalog.item(ing.itemId) : undefined;
    const kcal100 = item ? item.kcal100 : ing.customKcal100;
    if (kcal100 === undefined) return "kcal";
    const grams = this.grams(ing, item?.gramsPer);
    return grams === undefined ? "weight" : (grams / 100) * kcal100;
  }

  private grams(ing: ResolvedIngredient, gramsPer: Partial<Record<Unit, number>> | undefined): number | undefined {
    const { amount, unit } = ing.quantity;
    if (amount === null) return undefined;
    if (unit === "g") return amount;
    if (unit === "ml") return amount * (gramsPer?.ml ?? 1);
    const each = ing.itemId ? gramsPer?.[unit ?? "pc"] ?? (unit ? SPOON_GRAMS[unit] : undefined) : ing.customGramsPerUnit ?? (unit ? SPOON_GRAMS[unit] : undefined);
    return each === undefined ? undefined : amount * each;
  }
}
