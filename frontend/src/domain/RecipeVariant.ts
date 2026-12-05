import type { Unit } from "./Quantity";

export interface CustomIngredient {
  readonly id: string;
  readonly name: string;
  readonly amount: number | null;
  readonly unit: Unit | null;
  /** kcal per 100 g, typed in or looked up */
  readonly kcal100?: number;
  /** grams in one of `unit` (or in one piece when there is no unit) */
  readonly gramsPerUnit?: number;
}

export interface RecipeVariantData {
  recipeId: string;
  protein?: string;
  side?: string;
  /** slot -> option index chosen */
  choices: Record<string, number>;
  /** slot -> amount, expressed for the recipe's base servings */
  amounts: Record<string, number>;
  removed: string[];
  /** slot -> ingredient to use instead of what the recipe lists there */
  swaps?: Record<string, string>;
  custom: CustomIngredient[];
  /** step key -> replacement text written by the user */
  stepNotes: Record<string, string>;
  /** preferred number of servings when opening the recipe */
  servings?: number;
}

/**
 * The user's personal version of a recipe (copy-on-write over the original).
 * Immutable: every change returns a new instance so UI and persistence stay predictable.
 */
export class RecipeVariant {
  private constructor(private readonly data: RecipeVariantData) {}

  static empty(recipeId: string): RecipeVariant {
    return new RecipeVariant({ recipeId, choices: {}, amounts: {}, removed: [], custom: [], stepNotes: {} });
  }

  static fromJSON(d: Partial<RecipeVariantData> & { recipeId: string }): RecipeVariant {
    return new RecipeVariant({
      recipeId: d.recipeId,
      protein: d.protein,
      side: d.side,
      choices: { ...(d.choices ?? {}) },
      amounts: { ...(d.amounts ?? {}) },
      removed: [...(d.removed ?? [])],
      swaps: { ...(d.swaps ?? {}) },
      custom: [...(d.custom ?? [])],
      stepNotes: { ...(d.stepNotes ?? {}) },
      servings: d.servings
    });
  }

  get recipeId(): string { return this.data.recipeId; }
  get protein(): string | undefined { return this.data.protein; }
  get side(): string | undefined { return this.data.side; }
  get servings(): number | undefined { return this.data.servings; }
  get custom(): readonly CustomIngredient[] { return this.data.custom; }

  choice(slot: string): number { return this.data.choices[slot] ?? 0; }
  /** The option the person picked, if they picked one. */
  chosen(slot: string): number | undefined { return this.data.choices[slot]; }
  amount(slot: string): number | undefined { return this.data.amounts[slot]; }
  swap(slot: string): string | undefined { return this.data.swaps?.[slot]; }
  get swappedSlots(): string[] { return Object.keys(this.data.swaps ?? {}); }
  isRemoved(slot: string): boolean { return this.data.removed.includes(slot); }
  stepNote(key: string): string | undefined { return this.data.stepNotes[key]; }

  get isPristine(): boolean {
    const d = this.data;
    return !d.protein && !d.side && !Object.keys(d.choices).length && !Object.keys(d.amounts).length &&
      !d.removed.length && !Object.keys(d.swaps ?? {}).length && !d.custom.length && !Object.keys(d.stepNotes).length;
  }

  withProtein(itemId: string): RecipeVariant { return this.with({ protein: itemId }); }
  withSide(itemId: string): RecipeVariant { return this.with({ side: itemId }); }
  withServings(n: number): RecipeVariant { return this.with({ servings: n }); }

  /** Choose option `index`; choosing the slot's default (`defaultIndex`) clears the choice. */
  withChoice(slot: string, index: number, defaultIndex = 0): RecipeVariant {
    const choices = { ...this.data.choices, [slot]: index };
    if (index === defaultIndex) delete choices[slot];
    const amounts = { ...this.data.amounts };
    delete amounts[slot]; // a new option comes with its own default amount
    return this.with({ choices, amounts });
  }

  withAmount(slot: string, baseAmount: number): RecipeVariant {
    return this.with({ amounts: { ...this.data.amounts, [slot]: baseAmount } });
  }

  /** Use this ingredient in the slot (this recipe only); `null` goes back to what the recipe lists. */
  withSwap(slot: string, itemId: string | null): RecipeVariant {
    const swaps = { ...(this.data.swaps ?? {}) };
    if (itemId) swaps[slot] = itemId; else delete swaps[slot];
    return this.with({ swaps });
  }

  withRemoved(slot: string, removed: boolean): RecipeVariant {
    const set = new Set(this.data.removed);
    if (removed) set.add(slot); else set.delete(slot);
    return this.with({ removed: [...set] });
  }

  withCustom(ing: CustomIngredient): RecipeVariant {
    return this.with({ custom: [...this.data.custom.filter((c) => c.id !== ing.id), ing] });
  }

  withoutCustom(id: string): RecipeVariant {
    return this.with({ custom: this.data.custom.filter((c) => c.id !== id) });
  }

  withStepNote(key: string, text: string | null): RecipeVariant {
    const stepNotes = { ...this.data.stepNotes };
    if (text && text.trim()) stepNotes[key] = text.trim(); else delete stepNotes[key];
    return this.with({ stepNotes });
  }

  /** Back to the original recipe, keeping only the preferred servings. */
  reset(): RecipeVariant {
    return RecipeVariant.empty(this.recipeId).with({ servings: this.data.servings });
  }

  toJSON(): RecipeVariantData {
    return structuredClone(this.data);
  }

  private with(patch: Partial<RecipeVariantData>): RecipeVariant {
    return new RecipeVariant({ ...this.data, ...patch });
  }
}
