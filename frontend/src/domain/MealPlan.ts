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

/** Something the user added to the shopping list by hand. */
export interface ShoppingExtra {
  readonly id: string;
  readonly name: string;
  readonly quantity: string;
}

export interface MealPlanData {
  entries: (PlanEntry | null)[];
  /** shopping-list keys already bought */
  checked: Record<string, boolean>;
  /** things added to the shopping list by hand */
  extras: ShoppingExtra[];
  /** list items the user removed from the computed list */
  hidden: Record<string, boolean>;
  /** quantity text the user typed over the computed one, by item key */
  overrides: Record<string, string>;
}

/** One calendar week of breakfasts, lunches and dinners (Mon..Sun) plus that week's shopping edits. Immutable. */
export class MealPlan {
  private constructor(private readonly data: MealPlanData) {}

  static empty(): MealPlan {
    return new MealPlan({ entries: Array(SLOTS).fill(null), checked: {}, extras: [], hidden: {}, overrides: {} });
  }

  static fromJSON(d: Partial<MealPlanData> | undefined): MealPlan {
    const old = d?.entries ?? [];
    // Plans saved before meal slots existed hold one dinner per day (7 entries): move them to the dinner slot.
    const legacy = old.length > 0 && old.length <= DAYS;
    const entries: (PlanEntry | null)[] = Array(SLOTS).fill(null);
    old.forEach((e, i) => { if (e) entries[legacy ? slotOf(i, 2) : i] = e; });
    return new MealPlan({
      entries,
      checked: { ...(d?.checked ?? {}) },
      extras: (d?.extras ?? []).map((e) => ({ ...e })),
      hidden: { ...(d?.hidden ?? {}) },
      overrides: { ...(d?.overrides ?? {}) }
    });
  }

  get entries(): readonly (PlanEntry | null)[] { return this.data.entries; }
  get filledCount(): number { return this.data.entries.filter(Boolean).length; }
  entry(slot: number): PlanEntry | null { return this.data.entries[slot] ?? null; }
  slotsWith(recipeId: string): number[] {
    return this.data.entries.flatMap((e, i) => (e?.recipeId === recipeId ? [i] : []));
  }
  isChecked(key: string): boolean { return !!this.data.checked[key]; }
  get extras(): readonly ShoppingExtra[] { return this.data.extras; }
  isHidden(key: string): boolean { return !!this.data.hidden[key]; }
  get hiddenCount(): number { return Object.keys(this.data.hidden).length; }
  override(key: string): string | undefined { return this.data.overrides[key]; }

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

  /** The meals of another plan; this plan's shopping edits (ticks, extras, removals) stay as they are. */
  withMealsOf(other: MealPlan): MealPlan {
    return new MealPlan({ ...this.data, entries: other.data.entries.map((e) => (e ? { ...e } : null)) });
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

  addExtra(extra: ShoppingExtra): MealPlan {
    const name = extra.name.trim();
    if (!name) return this;
    return new MealPlan({ ...this.data, extras: [...this.data.extras, { id: extra.id, name, quantity: extra.quantity.trim() }] });
  }

  removeExtra(id: string): MealPlan {
    const checked = { ...this.data.checked };
    delete checked[`extra:${id}`];
    return new MealPlan({ ...this.data, checked, extras: this.data.extras.filter((e) => e.id !== id) });
  }

  /** Take a computed item off the list (it was already at home, say). */
  hide(key: string): MealPlan {
    return new MealPlan({ ...this.data, hidden: { ...this.data.hidden, [key]: true } });
  }

  restoreHidden(): MealPlan { return new MealPlan({ ...this.data, hidden: {} }); }

  /** Replace a computed quantity with your own text; empty text goes back to the computed one. */
  withOverride(key: string, text: string): MealPlan {
    const overrides = { ...this.data.overrides };
    const t = text.trim();
    if (t) overrides[key] = t; else delete overrides[key];
    return new MealPlan({ ...this.data, overrides });
  }

  clearChecked(): MealPlan { return new MealPlan({ ...this.data, checked: {} }); }

  /** Empty the meals and the tick-offs. Things you added to the list by hand stay. */
  clear(): MealPlan {
    return new MealPlan({ ...MealPlan.empty().data, extras: this.data.extras });
  }

  toJSON(): MealPlanData { return structuredClone(this.data); }

  private assertSlot(slot: number): void {
    if (!Number.isInteger(slot) || slot < 0 || slot >= SLOTS) throw new RangeError(`Slot must be 0..${SLOTS - 1}, got ${slot}`);
  }
}
