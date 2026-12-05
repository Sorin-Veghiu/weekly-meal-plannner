import type { Localized } from "./Localized";
import { Quantity } from "./Quantity";
import type { RecipeSeed, StepEntrySeed, OptionSeed } from "./SeedTypes";

/** One choice for an ingredient slot. `itemId === null` means "leave it out". */
export interface IngredientOption {
  readonly itemId: string | null;
  readonly quantity: Quantity;
}

export interface IngredientSlot {
  readonly slot: string;
  /** options[0] is the recipe's own choice; it can be "leave out" when the ingredient is a reflux trigger. */
  readonly options: readonly IngredientOption[];
  /**
   * What is used until the person chooses. A trigger the recipe would leave out is kept (the first real option):
   * the app marks it and the person decides whether to keep, change or remove it.
   */
  readonly defaultIndex: number;
}

export const NO_SIDE = "none";

/** Entity wrapping a recipe definition. Immutable; user changes live in RecipeVariant. */
export class Recipe {
  readonly slots: readonly IngredientSlot[];

  private readonly proteinSpec: RecipeSeed["protein"];
  private readonly sideSpec: RecipeSeed["side"];

  /** `canon` maps an ingredient that was merged into another to the one that replaced it. */
  constructor(private readonly seed: RecipeSeed, canon: (itemId: string) => string = (id) => id) {
    this.slots = seed.ingredients.map((ing) => {
      const primary: OptionSeed = ing.omit ? { omit: true } : { item: ing.item, amount: ing.amount, unit: ing.unit };
      const all = [primary, ...(ing.alts ?? [])];
      const defaultIndex = ing.omit && (ing.alts ?? []).some((a) => !a.omit && a.item) ? all.findIndex((o) => !o.omit && o.item) : 0;
      return { slot: ing.slot, options: all.map((o) => Recipe.toOption(o, ing.amount ?? null, ing.unit ?? null, canon)), defaultIndex };
    });
    const unique = (ids: string[]) => [...new Set(ids.map(canon))];
    this.proteinSpec = seed.protein && { ...seed.protein, options: unique(seed.protein.options) };
    this.sideSpec = seed.side && { ...seed.side, options: unique(seed.side.options) };
  }

  private static toOption(o: OptionSeed, fallbackAmount: number | null, fallbackUnit: OptionSeed["unit"], canon: (id: string) => string): IngredientOption {
    if (o.omit || !o.item) return { itemId: null, quantity: Quantity.toTaste() };
    const amount = o.amount !== undefined ? o.amount : fallbackAmount;
    const unit = o.unit !== undefined ? o.unit : fallbackUnit;
    return { itemId: canon(o.item), quantity: amount === null ? Quantity.toTaste() : Quantity.of(amount, unit ?? null) };
  }

  get id(): string { return this.seed.id; }
  get title(): Localized { return this.seed.title; }
  get source(): RecipeSeed["source"] { return this.seed.source; }
  get baseMinutes(): number { return this.seed.minutes; }
  get kcalPerServing(): number { return this.seed.kcalPerServing; }
  get baseServings(): number { return this.seed.baseServings; }
  get isFavourite(): boolean { return this.seed.favourite; }
  get tags(): readonly string[] { return this.seed.tags ?? []; }
  get steps(): readonly StepEntrySeed[] { return this.seed.steps; }
  get suggestedSides(): readonly string[] { return this.seed.suggestedSides; }
  get isBread(): boolean { return this.tags.includes("bread"); }
  /** pasted in by the user (built-in recipes also use source "X", so the tag is what marks these) */
  get isUser(): boolean { return this.tags.includes("mine"); }

  get protein(): RecipeSeed["protein"] { return this.proteinSpec; }
  get side(): RecipeSeed["side"] { return this.sideSpec; }

  get defaultProtein(): string | undefined { return this.proteinSpec?.options[0]; }
  get defaultSide(): string | undefined { return this.sideSpec?.options[0]; }

  slot(name: string): IngredientSlot | undefined {
    return this.slots.find((s) => s.slot === name);
  }
}
