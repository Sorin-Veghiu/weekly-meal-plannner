import type { Catalog } from "../domain/Catalog";
import type { DietaryAdvisor, DietaryObservation } from "../domain/DietaryAdvisor";
import type { Lang } from "../domain/Localized";
import type { MealPlan } from "../domain/MealPlan";
import type { Preferences } from "../domain/Preferences";
import type { RecipeFilter, RecipeMatch, RecipeQuery } from "../domain/RecipeQuery";
import type { RecipeResolver, ResolvedRecipe } from "../domain/RecipeResolver";
import type { RecipeVariant } from "../domain/RecipeVariant";
import type { ShoppingLine, ShoppingListBuilder } from "../domain/ShoppingListBuilder";
import type { RenderedStep } from "../domain/Step";
import type { StepRenderer } from "../domain/StepRenderer";
import type { ChangeNotifier } from "./ChangeNotifier";
import type { PlanStore, PreferencesStore, VariantReader, VariantRepository } from "./ports";

/** Read side for recipes: browsing, searching, opening one with your edits applied. */
export class RecipeService {
  constructor(
    private readonly catalog: Catalog,
    private readonly variants: VariantReader,
    private readonly prefs: PreferencesStore,
    private readonly resolver: RecipeResolver,
    private readonly renderer: StepRenderer,
    private readonly advisor: DietaryAdvisor,
    private readonly query: RecipeQuery
  ) {}

  resolve(recipeId: string, servings?: number): ResolvedRecipe {
    const variant = this.variants.get(recipeId);
    const recipe = this.catalog.recipe(recipeId);
    const fallback = recipe.isBread ? recipe.baseServings : this.prefs.get().defaultServings;
    return this.resolver.resolve(recipe, variant, servings ?? variant.servings ?? fallback);
  }

  search(text: string, filter: RecipeFilter, lang: Lang): RecipeMatch[] {
    const all = this.catalog.recipes.map((r) => this.resolve(r.id));
    return this.query.run(all, text, filter, lang);
  }

  steps(r: ResolvedRecipe, lang: Lang): RenderedStep[] {
    return this.renderer.render(r, lang);
  }

  observation(r: ResolvedRecipe, lang: Lang): DietaryObservation {
    return this.advisor.observe(r, lang);
  }

  hasIrritant(r: ResolvedRecipe): boolean {
    return this.advisor.hasIrritant(r);
  }
}

/** Write side for a recipe's personal version. */
export class VariantService {
  constructor(private readonly variants: VariantRepository, private readonly notifier: ChangeNotifier) {}

  get(recipeId: string): RecipeVariant {
    return this.variants.get(recipeId);
  }

  update(recipeId: string, change: (v: RecipeVariant) => RecipeVariant): void {
    this.variants.save(change(this.variants.get(recipeId)));
    this.notifier.notify();
  }

  reset(recipeId: string): void {
    this.update(recipeId, (v) => v.reset());
  }
}

export class PlanService {
  constructor(private readonly plans: PlanStore, private readonly notifier: ChangeNotifier) {}

  get(): MealPlan { return this.plans.get(); }

  private change(fn: (p: MealPlan) => MealPlan): void {
    this.plans.save(fn(this.plans.get()));
    this.notifier.notify();
  }

  assign(slot: number, recipeId: string, servings: number): void { this.change((p) => p.assign(slot, recipeId, servings)); }
  toggleSlot(slot: number, recipeId: string, servings: number): void {
    this.change((p) => (p.entry(slot)?.recipeId === recipeId ? p.clearSlot(slot) : p.assign(slot, recipeId, servings)));
  }
  clearSlot(slot: number): void { this.change((p) => p.clearSlot(slot)); }
  setServings(slot: number, servings: number): void { this.change((p) => p.withServings(slot, servings)); }
  toggleChecked(key: string): void { this.change((p) => p.toggleChecked(key)); }
  clear(): void { this.change((p) => p.clear()); }
}

export class ShoppingService {
  constructor(
    private readonly plans: PlanStore,
    private readonly recipes: RecipeService,
    private readonly catalog: Catalog,
    private readonly builder: ShoppingListBuilder
  ) {}

  lines(lang: Lang): ShoppingLine[] {
    const planned = this.plans.get().entries
      .filter((e): e is NonNullable<typeof e> => !!e && this.catalog.hasRecipe(e.recipeId))
      .map((e) => this.recipes.resolve(e.recipeId, e.servings));
    return this.builder.build(planned, lang);
  }

  asText(lang: Lang): string {
    return this.lines(lang)
      .map((l) => `- ${l.name}: ${l.quantities.join(" + ")}${l.shelf ? ` [${l.shelf}]` : ""}`)
      .join("\n");
  }
}

export class PreferencesService {
  constructor(private readonly store: PreferencesStore, private readonly notifier: ChangeNotifier) {}
  get(): Preferences { return this.store.get(); }
  update(fn: (p: Preferences) => Preferences): void {
    this.store.save(fn(this.store.get()));
    this.notifier.notify();
  }
}
