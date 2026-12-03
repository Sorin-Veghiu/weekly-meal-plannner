import type { PlanStore, PreferencesStore, SyncSettingsStore, UserRecipeStore, VariantRepository } from "../../application/ports";
import type { UserRecipeDoc } from "../../domain/UserRecipe";
import { MealPlan, type MealPlanData } from "../../domain/MealPlan";
import { EMPTY_SYNC, Preferences, type PreferencesData, type SyncSettings } from "../../domain/Preferences";
import { RecipeVariant, type RecipeVariantData } from "../../domain/RecipeVariant";
import type { DocumentCache } from "./DocumentCache";

export class DocumentVariantRepository implements VariantRepository {
  constructor(private readonly cache: DocumentCache) {}
  get(recipeId: string): RecipeVariant {
    const d = this.cache.get("variant", recipeId);
    return d ? RecipeVariant.fromJSON(d.data as RecipeVariantData) : RecipeVariant.empty(recipeId);
  }
  save(v: RecipeVariant): void { this.cache.put("variant", v.recipeId, v.toJSON()); }
}

export class DocumentPlanStore implements PlanStore {
  constructor(private readonly cache: DocumentCache) {}
  get(): MealPlan { return MealPlan.fromJSON(this.cache.get("plan", "week")?.data as MealPlanData | undefined); }
  save(p: MealPlan): void { this.cache.put("plan", "week", p.toJSON()); }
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
