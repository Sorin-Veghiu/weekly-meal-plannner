import type { Catalog } from "./Catalog";
import type { IngredientOption } from "./Recipe";
import { NO_SIDE, Recipe } from "./Recipe";
import { Quantity } from "./Quantity";
import type { RecipeVariant } from "./RecipeVariant";
import type { IrritantTag } from "./SeedTypes";

export const MIN_SERVINGS = 1;
export const MAX_SERVINGS = 6;

const OIL = "olive_oil";
const OIL_PROTEIN_METHODS = new Set(["strip", "steak", "medallion", "chop", "readyDice"]);
const OIL_SIDE_METHODS = new Set(["ovenRoast", "couscous"]);

export interface ResolvedIngredient {
  readonly slot: string;
  /** null when the slot is left out */
  readonly itemId: string | null;
  /** set only for user-added ingredients (free text) */
  readonly customName?: string;
  /** nutrition the user gave for a free-text ingredient */
  readonly customKcal100?: number;
  readonly customGramsPerUnit?: number;
  readonly quantity: Quantity;
  readonly optionIndex: number;
  /** the option used when the person has not chosen one */
  readonly defaultIndex?: number;
  readonly options: readonly IngredientOption[];
  /** user picked something other than the recipe default */
  readonly changed: boolean;
  readonly omitted: boolean;
  readonly custom: boolean;
  readonly kind: "protein" | "side" | "ingredient" | "custom";
  readonly irritant?: IrritantTag;
}

export interface ResolvedRecipe {
  readonly recipe: Recipe;
  readonly variant: RecipeVariant;
  readonly servings: number;
  /** servings / baseServings */
  readonly factor: number;
  readonly proteinId?: string;
  readonly sideId?: string;
  readonly ingredients: readonly ResolvedIngredient[];
  readonly minutes: number;
  readonly kcalPerServing: number;
}

/**
 * Applies a user's variant and a servings count to a recipe.
 * Single responsibility: turning (recipe, variant, servings) into concrete ingredients.
 */
export class RecipeResolver {
  constructor(private readonly catalog: Catalog) {}

  clampServings(n: number): number {
    return Math.min(MAX_SERVINGS, Math.max(MIN_SERVINGS, Math.round(n)));
  }

  resolve(recipe: Recipe, variant: RecipeVariant, servings?: number): ResolvedRecipe {
    const s = this.clampServings(servings ?? variant.servings ?? recipe.baseServings);
    const factor = s / recipe.baseServings;
    const out: ResolvedIngredient[] = [];

    const proteinId = recipe.protein ? this.pick(variant.protein, recipe.protein.options) : undefined;
    if (recipe.protein && proteinId) {
      const base = variant.amount("protein") ?? recipe.protein.amount;
      out.push(this.single("protein", "protein", proteinId, Quantity.of(base, recipe.protein.unit).scale(factor),
        proteinId !== recipe.defaultProtein, variant.amount("protein") !== undefined));
    }

    const sideId = recipe.side ? this.pick(variant.side, recipe.side.options) : undefined;
    if (sideId && sideId !== NO_SIDE) {
      const spec = this.catalog.item(sideId).side;
      if (spec) {
        // side amounts in the catalog are for 2 people
        const base = variant.amount("side") ?? spec.amount * (recipe.baseServings / 2);
        out.push(this.single("side", "side", sideId, Quantity.of(base, spec.unit).scale(factor),
          sideId !== recipe.defaultSide, variant.amount("side") !== undefined));
      }
    }

    for (const slot of recipe.slots) {
      const index = Math.min(variant.chosen(slot.slot) ?? slot.defaultIndex, slot.options.length - 1);
      const option = slot.options[index];
      const removed = variant.isRemoved(slot.slot);
      const override = variant.amount(slot.slot);
      const qty = option.quantity.isToTaste ? option.quantity
        : (override !== undefined ? option.quantity.withAmount(override) : option.quantity).scale(factor);
      const swapped = variant.swap(slot.slot);
      const itemId = removed ? null : swapped ? this.catalog.canon(swapped) : option.itemId;
      out.push({
        slot: slot.slot,
        itemId,
        quantity: qty,
        optionIndex: index, defaultIndex: slot.defaultIndex,
        options: slot.options,
        changed: index !== slot.defaultIndex || removed || override !== undefined || !!swapped,
        omitted: itemId === null,
        custom: false,
        kind: "ingredient",
        irritant: itemId ? this.catalog.item(itemId).irritant : undefined
      });
    }

    // Strategies cook meat/roast sides in a teaspoon of oil; list it so the shopping list and counter-check include it.
    if (!out.some((i) => i.itemId === OIL) && this.needsPanOil(proteinId, sideId)) {
      out.push({ slot: "panOil", itemId: OIL, quantity: Quantity.of(1, "tsp").scale(factor), optionIndex: 0, options: [],
        changed: false, omitted: false, custom: false, kind: "ingredient" });
    }

    for (const c of variant.custom) {
      const q = c.amount === null ? Quantity.toTaste() : Quantity.of(c.amount, c.unit).scale(factor);
      out.push({ slot: c.id, itemId: null, customName: c.name, customKcal100: c.kcal100, customGramsPerUnit: c.gramsPerUnit, quantity: q, optionIndex: 0, options: [],
        changed: true, omitted: false, custom: true, kind: "custom" });
    }

    return {
      recipe, variant, servings: s, factor, proteinId, sideId, ingredients: out,
      minutes: this.minutes(recipe, sideId),
      kcalPerServing: recipe.kcalPerServing
    };
  }

  private needsPanOil(proteinId?: string, sideId?: string): boolean {
    const p = proteinId ? this.catalog.item(proteinId).protein?.method : undefined;
    const c = sideId && sideId !== NO_SIDE ? this.catalog.item(sideId).side?.method : undefined;
    return (!!p && OIL_PROTEIN_METHODS.has(p)) || (!!c && OIL_SIDE_METHODS.has(c));
  }

  private pick(chosen: string | undefined, options: readonly string[]): string {
    const c = chosen && this.catalog.canon(chosen);
    return c && options.includes(c) ? c : options[0];
  }

  private single(slot: string, kind: "protein" | "side", itemId: string, quantity: Quantity, swapped: boolean, amountChanged: boolean): ResolvedIngredient {
    return {
      slot, itemId, quantity, optionIndex: 0, options: [], changed: swapped || amountChanged,
      omitted: false, custom: false, kind, irritant: this.catalog.item(itemId).irritant
    };
  }

  /** Total time changes when a slower/faster side is chosen (sides cook in parallel beyond ~8 min of overlap). */
  private minutes(recipe: Recipe, sideId?: string): number {
    if (!recipe.side) return recipe.baseMinutes;
    const t = (id?: string) => (id && id !== NO_SIDE ? this.catalog.item(id).side?.minutes ?? 0 : 0);
    const d = t(recipe.defaultSide);
    const n = t(sideId);
    return Math.max(10, recipe.baseMinutes - Math.max(d - 8, 0) + Math.max(n - 8, 0));
  }
}
