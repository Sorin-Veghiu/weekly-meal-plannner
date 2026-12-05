import type { CookStore, LocalSlots, ItemStore, VariantSource, PlanStore, PreferencesStore, SyncSettingsStore, UserRecipeStore, VariantRepository } from "../../application/ports";
import type { Week } from "../../domain/Week";
import type { ItemDoc } from "../../domain/ItemDoc";
import type { UserRecipeDoc } from "../../domain/UserRecipe";
import { MealPlan, type MealPlanData } from "../../domain/MealPlan";
import { EMPTY_SYNC, Preferences, type PreferencesData, type SyncSettings } from "../../domain/Preferences";
import { RecipeVariant, type RecipeVariantData } from "../../domain/RecipeVariant";
import type { DocumentCache } from "./DocumentCache";

export class DocumentVariantRepository implements VariantRepository, VariantSource {
  constructor(private readonly cache: DocumentCache) {}
  get(recipeId: string): RecipeVariant {
    const d = this.cache.get("variant", recipeId);
    return d ? RecipeVariant.fromJSON(d.data as RecipeVariantData) : RecipeVariant.empty(recipeId);
  }
  save(v: RecipeVariant): void { this.cache.put("variant", v.recipeId, v.toJSON()); }
  all(): readonly RecipeVariant[] {
    return this.cache.all().filter((d) => d.kind === "variant").map((d) => RecipeVariant.fromJSON(d.data as RecipeVariantData));
  }
}

export class DocumentPlanStore implements PlanStore {
  constructor(private readonly cache: DocumentCache) {}
  find(week: Week): MealPlan | null {
    const d = this.cache.get("plan", `w${week.key}`);
    return d ? MealPlan.fromJSON(d.data as MealPlanData) : null;
  }
  legacy(): MealPlan | null {
    const d = this.cache.get("plan", "week");
    return d ? MealPlan.fromJSON(d.data as MealPlanData) : null;
  }
  save(week: Week, p: MealPlan): void { this.cache.put("plan", `w${week.key}`, p.toJSON()); }
}

export class DocumentPreferencesStore implements PreferencesStore {
  constructor(private readonly cache: DocumentCache) {}
  get(): Preferences { return Preferences.fromJSON(this.cache.get("prefs", "user")?.data as Partial<PreferencesData> | undefined); }
  save(p: Preferences): void { this.cache.put("prefs", "user", p.toJSON()); }
}

export class DocumentSyncSettingsStore implements SyncSettingsStore {
  constructor(private readonly cache: DocumentCache) {}
  get(): SyncSettings { return { ...EMPTY_SYNC, ...(this.cache.get("local", "sync")?.data as Partial<SyncSettings> | undefined) }; }
  save(s: SyncSettings): void { this.cache.put("local", "sync", s); }
}

export class DocumentUserRecipeStore implements UserRecipeStore {
  private memo: { revision: number; docs: readonly UserRecipeDoc[] } | null = null;
  constructor(private readonly cache: DocumentCache) {}
  /** Same array instance until a document changes, so the catalog can memoize on it. */
  all(): readonly UserRecipeDoc[] {
    if (this.memo?.revision !== this.cache.revision) {
      const docs = this.cache.all().filter((d) => d.kind === "recipe").map((d) => d.data as UserRecipeDoc);
      this.memo = { revision: this.cache.revision, docs };
    }
    return this.memo.docs;
  }
  save(doc: UserRecipeDoc): void { this.cache.put("recipe", doc.recipe.id, doc); }
}

export class DocumentItemStore implements ItemStore {
  private memo: { revision: number; docs: ReadonlyMap<string, ItemDoc> } | null = null;
  constructor(private readonly cache: DocumentCache) {}
  /** Same Map instance until a document changes, so the catalog can memoize on it. */
  all(): ReadonlyMap<string, ItemDoc> {
    if (this.memo?.revision !== this.cache.revision) {
      const docs = new Map(this.cache.all().filter((d) => d.kind === "item").map((d) => [d.key, d.data as ItemDoc] as const));
      this.memo = { revision: this.cache.revision, docs };
    }
    return this.memo.docs;
  }
  save(id: string, doc: ItemDoc): void { this.cache.put("item", id, doc); }
}

/** Small device-only values (not synced), kept as "local" documents. */
export class DocumentLocalSlots implements LocalSlots {
  constructor(private readonly cache: DocumentCache) {}
  read(key: string): unknown { return this.cache.get("local", key)?.data; }
  write(key: string, value: unknown): void { this.cache.put("local", key, value); }
}

/** Shared cooking progress: one small document per recipe, per step and per person, so two phones never overwrite each other. */
export class DocumentCookStore implements CookStore {
  constructor(private readonly cache: DocumentCache, private readonly kind: "cook" | "proposal" | "fav" = "cook") {}
  read(key: string): unknown { return this.cache.get(this.kind, key)?.data; }
  write(key: string, value: unknown): void { this.cache.put(this.kind, key, value); }
  keys(prefix: string): string[] { return this.cache.all().filter((d) => d.kind === this.kind && d.key.startsWith(prefix)).map((d) => d.key); }
}
