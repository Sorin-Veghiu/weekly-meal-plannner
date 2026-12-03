export const DAYS = 7;
export const MEALS = ["breakfast", "lunch", "dinner"] as const;
export type Meal = (typeof MEALS)[number];
export const SLOTS = DAYS * MEALS.length;

/** A slot is one meal on one day: index = day * 3 + meal (0 = Monday breakfast ... 20 = Sunday dinner). */
export const slotOf = (day: number, meal: number): number => day * MEALS.length + meal;
export const dayOf = (slot: number): number => Math.floor(slot / MEALS.length);
export const mealOf = (slot: number): number => slot % MEALS.length;

export interface PlanEntry {
  readonly recipeId: string;
  readonly servings: number;
}

export interface MealPlanData {
  entries: (PlanEntry | null)[];
  /** shopping-list keys already bought */
  checked: Record<string, boolean>;
}

/** A week of breakfasts, lunches and dinners (Mon..Sun) plus shopping tick-offs. Immutable. */
export class MealPlan {
  private constructor(private readonly data: MealPlanData) {}

  static empty(): MealPlan {
    return new MealPlan({ entries: Array(SLOTS).fill(null), checked: {} });
  }

  static fromJSON(d: Partial<MealPlanData> | undefined): MealPlan {
    const old = d?.entries ?? [];
    // Plans saved before meal slots existed hold one dinner per day (7 entries): move them to the dinner slot.
    const legacy = old.length > 0 && old.length <= DAYS;
    const entries: (PlanEntry | null)[] = Array(SLOTS).fill(null);
    old.forEach((e, i) => { if (e) entries[legacy ? slotOf(i, 2) : i] = e; });
    return new MealPlan({ entries, checked: { ...(d?.checked ?? {}) } });
  }

  get entries(): readonly (PlanEntry | null)[] { return this.data.entries; }
  get filledCount(): number { return this.data.entries.filter(Boolean).length; }
  entry(slot: number): PlanEntry | null { return this.data.entries[slot] ?? null; }
  slotsWith(recipeId: string): number[] {
    return this.data.entries.flatMap((e, i) => (e?.recipeId === recipeId ? [i] : []));
  }
  isChecked(key: string): boolean { return !!this.data.checked[key]; }

  assign(slot: number, recipeId: string, servings: number): MealPlan {
    this.assertSlot(slot);
    const entries = [...this.data.entries];
    entries[slot] = { recipeId, servings };
    return new MealPlan({ ...this.data, entries });
  }

  clearSlot(slot: number): MealPlan {
    this.assertSlot(slot);
    const entries = [...this.data.entries];
    entries[slot] = null;
    return new MealPlan({ ...this.data, entries });
  }

  withServings(slot: number, servings: number): MealPlan {
    const e = this.entry(slot);
    return e ? this.assign(slot, e.recipeId, servings) : this;
  }

  toggleChecked(key: string): MealPlan {
    const checked = { ...this.data.checked, [key]: !this.data.checked[key] };
    if (!checked[key]) delete checked[key];
    return new MealPlan({ ...this.data, checked });
  }

  clear(): MealPlan { return MealPlan.empty(); }

  toJSON(): MealPlanData { return structuredClone(this.data); }

  private assertSlot(slot: number): void {
    if (!Number.isInteger(slot) || slot < 0 || slot >= SLOTS) throw new RangeError(`Slot must be 0..${SLOTS - 1}, got ${slot}`);
  }
}
