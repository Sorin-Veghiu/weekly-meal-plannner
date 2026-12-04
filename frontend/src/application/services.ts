import type { Catalog } from "../domain/Catalog";
import type { DietaryAdvisor, DietaryObservation } from "../domain/DietaryAdvisor";
import type { Lang } from "../domain/Localized";
import { MealPlan } from "../domain/MealPlan";
import type { Preferences } from "../domain/Preferences";
import type { RecipeFilter, RecipeMatch, RecipeQuery } from "../domain/RecipeQuery";
import type { RecipeResolver, ResolvedRecipe } from "../domain/RecipeResolver";
import { RecipeVariant } from "../domain/RecipeVariant";
import type { ShoppingLine, ShoppingListBuilder } from "../domain/ShoppingListBuilder";
import type { RenderedStep } from "../domain/Step";
import type { StepRenderer } from "../domain/StepRenderer";
import type { ChangeNotifier } from "./ChangeNotifier";
import { Week } from "../domain/Week";
import type { KcalEstimator } from "../domain/KcalEstimator";
import type { Unit } from "../domain/Quantity";
import type { Clock, NutritionGateway, NutritionHit, SpaceGateway, SpaceInfo, PlanReader, PlanStore, PreferencesStore, UserRecipeStore, VariantReader, VariantRepository } from "./ports";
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
    private readonly query: RecipeQuery,
    private readonly kcalEstimator: KcalEstimator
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

  /**
   * Calories per serving for this version of the recipe. A built-in recipe starts from its cookbook figure and
   * moves by what your changes add or remove; your own recipes are summed from their ingredients.
   * `partial` means some ingredient has no calories yet, so the real number is higher or lower than shown.
   */
  kcal(r: ResolvedRecipe): KcalInfo {
    const now = this.kcalEstimator.estimate(r);
    const book = r.recipe.kcalPerServing;
    let value: number | null;
    let unknown = now.unknown;
    if (book > 0) {
      const original = this.kcalEstimator.estimate(this.resolver.resolve(r.recipe, RecipeVariant.empty(r.recipe.id), r.servings));
      value = Math.max(0, book + now.perServing - original.perServing);
      unknown = now.unknown.filter((u) => !original.unknown.some((o) => o.slot === u.slot && o.missing === u.missing));
    } else {
      value = now.counted > 0 ? now.perServing : null;
    }
    return { perServing: value === null ? null : Math.round(value / 5) * 5, partial: unknown.length > 0, unknown };
  }
}

export interface KcalInfo {
  perServing: number | null;
  partial: boolean;
  unknown: readonly { slot: string; missing: "kcal" | "weight" }[];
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

/** The plan and shopping edits of one calendar week at a time; `shift` moves between weeks. */
export class PlanService implements PlanReader {
  private selected: Week;

  constructor(
    private readonly plans: PlanStore,
    private readonly notifier: ChangeNotifier,
    private readonly clock: Clock,
    private readonly newId: () => string = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  ) {
    this.selected = this.thisWeek();
  }

  thisWeek(): Week { return Week.of(new Date(this.clock.now())); }
  week(): Week { return this.selected; }
  isThisWeek(): boolean { return this.selected.equals(this.thisWeek()); }

  shift(weeks: number): void { this.select(this.selected.shift(weeks)); }
  goToThisWeek(): void { this.select(this.thisWeek()); }
  private select(w: Week): void {
    if (w.equals(this.selected)) return;
    this.selected = w;
    this.notifier.notify();
  }

  /** A week nobody has planned yet is empty, except that the old undated plan shows up in the current week. */
  get(): MealPlan { return this.read(this.selected); }
  private read(w: Week): MealPlan {
    return this.plans.find(w) ?? (w.equals(this.thisWeek()) ? this.plans.legacy() : null) ?? MealPlan.empty();
  }

  private change(fn: (p: MealPlan) => MealPlan): void {
    this.plans.save(this.selected, fn(this.read(this.selected)));
    this.notifier.notify();
  }

  assign(slot: number, recipeId: string, servings: number): void { this.change((p) => p.assign(slot, recipeId, servings)); }
  toggleSlot(slot: number, recipeId: string, servings: number): void {
    this.change((p) => (p.entry(slot)?.recipeId === recipeId ? p.clearSlot(slot) : p.assign(slot, recipeId, servings)));
  }
  clearSlot(slot: number): void { this.change((p) => p.clearSlot(slot)); }
  setServings(slot: number, servings: number): void { this.change((p) => p.withServings(slot, servings)); }
  clear(): void { this.change((p) => p.clear()); }

  /** Is there already a plan in the week after this one? (the screen asks before replacing it) */
  nextWeekHasMeals(): boolean { return (this.plans.find(this.selected.shift(1))?.filledCount ?? 0) > 0; }

  /** Put this week's meals into next week and go there. Shopping ticks and edits of this week are not carried over. */
  copyToNextWeek(): void {
    const next = this.selected.shift(1);
    const target = this.plans.find(next) ?? MealPlan.empty();
    this.plans.save(next, target.withMealsOf(this.read(this.selected)));
    this.selected = next;
    this.notifier.notify();
  }

  toggleChecked(key: string): void { this.change((p) => p.toggleChecked(key)); }
  clearChecked(): void { this.change((p) => p.clearChecked()); }
  addExtra(name: string, quantity: string): void { this.change((p) => p.addExtra({ id: this.newId(), name, quantity })); }
  removeExtra(id: string): void { this.change((p) => p.removeExtra(id)); }
  hideItem(key: string): void { this.change((p) => p.hide(key)); }
  restoreHidden(): void { this.change((p) => p.restoreHidden()); }
  setQuantity(key: string, text: string): void { this.change((p) => p.withOverride(key, text)); }
}

export class ShoppingService {
  constructor(
    private readonly plans: PlanReader,
    private readonly recipes: RecipeService,
    private readonly catalog: Catalog,
    private readonly builder: ShoppingListBuilder
  ) {}

  /** What to buy this week: the planned recipes' ingredients, with your removals and quantity edits, then what you added. */
  lines(lang: Lang): ShoppingLine[] {
    const plan = this.plans.get();
    const planned = plan.entries
      .filter((e): e is NonNullable<typeof e> => !!e && this.catalog.hasRecipe(e.recipeId))
      .map((e) => this.recipes.resolve(e.recipeId, e.servings));
    const computed = this.builder.build(planned, lang)
      .filter((l) => !plan.isHidden(l.key))
      .map((l) => {
        const own = plan.override(l.key);
        return own ? { ...l, quantities: [own], edited: true } : l;
      });
    const extras: ShoppingLine[] = plan.extras.map((e) => ({
      key: `extra:${e.id}`, name: e.name, shelf: "", aisle: "other", quantities: e.quantity ? [e.quantity] : [], pantry: false, usedIn: [], extra: true
    }));
    return [...computed, ...extras];
  }

  asText(lang: Lang): string {
    return this.lines(lang)
      .map((l) => `- ${l.name}${l.quantities.length ? `: ${l.quantities.join(" + ")}` : ""}${l.shelf ? ` [${l.shelf}]` : ""}`)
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

  /** Calories (per 100 g) and the weight of one `unit` for an ingredient of your own recipe. */
  setNutrition(recipeId: string, itemId: string, patch: { kcal100?: number; gramsPerUnit?: { unit: Unit | null; grams: number } }): void {
    const doc = this.store.all().find((d) => d.recipe.id === recipeId);
    const item = doc?.items[itemId];
    if (!doc || !item) return;
    const next = { ...item };
    if (patch.kcal100 !== undefined) next.kcal100 = patch.kcal100;
    if (patch.gramsPerUnit) next.gramsPer = { ...item.gramsPer, [patch.gramsPerUnit.unit ?? "pc"]: patch.gramsPerUnit.grams };
    this.store.save({ ...doc, items: { ...doc.items, [itemId]: next } });
    this.notifier.notify();
  }

  remove(id: string): void {
    const doc = this.store.all().find((d) => d.recipe.id === id);
    if (!doc) return;
    this.store.save({ ...doc, deleted: true });
    this.notifier.notify();
  }
}

/** Looks up calories for a food name. Never throws for a normal "nothing found". */
export class NutritionService {
  constructor(private readonly gateway: NutritionGateway) {}
  async search(query: string): Promise<NutritionHit[]> {
    const q = query.trim();
    return q.length < 2 ? [] : this.gateway.search(q.slice(0, 60));
  }
}

/** Invite someone, accept an invitation, or leave. After any change the device syncs so it shows the right data at once. */
export class SpaceService {
  constructor(private readonly gateway: SpaceGateway, private readonly afterChange: () => Promise<void>) {}

  get(): Promise<SpaceInfo> { return this.gateway.get(); }
  invite(email: string): Promise<SpaceInfo> { return this.gateway.invite(email); }
  uninvite(email: string): Promise<SpaceInfo> { return this.gateway.uninvite(email); }
  remove(email: string): Promise<SpaceInfo> { return this.changed(this.gateway.remove(email)); }
  join(ownerEmail: string): Promise<SpaceInfo> { return this.changed(this.gateway.join(ownerEmail)); }
  leave(): Promise<SpaceInfo> { return this.changed(this.gateway.leave()); }

  private async changed(p: Promise<SpaceInfo>): Promise<SpaceInfo> {
    const info = await p;
    await this.afterChange();
    return info;
  }
}
