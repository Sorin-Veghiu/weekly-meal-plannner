export const DAYS = 7;

export interface PlanEntry {
  readonly recipeId: string;
  readonly servings: number;
}

export interface MealPlanData {
  entries: (PlanEntry | null)[];
  /** shopping-list keys already bought */
  checked: Record<string, boolean>;
}

/** A week of dinners (Mon..Sun) plus shopping tick-offs. Immutable. */
export class MealPlan {
  private constructor(private readonly data: MealPlanData) {}

  static empty(): MealPlan {
    return new MealPlan({ entries: Array(DAYS).fill(null), checked: {} });
  }

  static fromJSON(d: Partial<MealPlanData> | undefined): MealPlan {
    const entries = Array.from({ length: DAYS }, (_, i) => d?.entries?.[i] ?? null);
    return new MealPlan({ entries, checked: { ...(d?.checked ?? {}) } });
  }

  get entries(): readonly (PlanEntry | null)[] { return this.data.entries; }
  get filledCount(): number { return this.data.entries.filter(Boolean).length; }
  entry(day: number): PlanEntry | null { return this.data.entries[day] ?? null; }
  daysWith(recipeId: string): number[] {
    return this.data.entries.flatMap((e, i) => (e?.recipeId === recipeId ? [i] : []));
  }
  isChecked(key: string): boolean { return !!this.data.checked[key]; }

  assign(day: number, recipeId: string, servings: number): MealPlan {
    this.assertDay(day);
    const entries = [...this.data.entries];
    entries[day] = { recipeId, servings };
    return new MealPlan({ ...this.data, entries });
  }

  clearDay(day: number): MealPlan {
    this.assertDay(day);
    const entries = [...this.data.entries];
    entries[day] = null;
    return new MealPlan({ ...this.data, entries });
  }

  withServings(day: number, servings: number): MealPlan {
    const e = this.entry(day);
    return e ? this.assign(day, e.recipeId, servings) : this;
  }

  toggleChecked(key: string): MealPlan {
    const checked = { ...this.data.checked, [key]: !this.data.checked[key] };
    if (!checked[key]) delete checked[key];
    return new MealPlan({ ...this.data, checked });
  }

  clear(): MealPlan { return MealPlan.empty(); }

  toJSON(): MealPlanData { return structuredClone(this.data); }

  private assertDay(day: number): void {
    if (!Number.isInteger(day) || day < 0 || day >= DAYS) throw new RangeError(`Day must be 0..6, got ${day}`);
  }
}
