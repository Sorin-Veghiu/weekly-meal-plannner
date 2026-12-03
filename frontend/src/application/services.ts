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
import type { PlanStore, PreferencesStore, UserRecipeStore, VariantReader, VariantRepository } from "./ports";
import type { RecipeDraft, UserRecipeBuilder } from "../domain/UserRecipeBuilder";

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

/** Adds recipes the user pasted in, and removes them again. */
export class UserRecipeService {
  constructor(
    private readonly store: UserRecipeStore,
    private readonly builder: UserRecipeBuilder,
    private readonly notifier: ChangeNotifier,
    private readonly newId: () => string = () => `u-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  ) {}

  /** Read pasted text into an editable draft. Nothing is saved yet. */
  draft(text: string, fallbackTitle: string): RecipeDraft {
    return this.builder.draftFrom(text, fallbackTitle);
  }

  /** Minutes mentioned in a step's text, if any. */
  timerIn(text: string): number | undefined { return this.builder.timer(text); }

  /** Match a free-text ingredient name to the catalog (used while editing the draft). */
  match(name: string): string | null { return this.builder.match(name); }

  add(draft: RecipeDraft): string {
    const id = this.newId();
    this.store.save(this.builder.build(draft, id));
    this.notifier.notify();
    return id;
  }

  remove(id: string): void {
    const doc = this.store.all().find((d) => d.recipe.id === id);
    if (!doc) return;
    this.store.save({ ...doc, deleted: true });
    this.notifier.notify();
  }
}
