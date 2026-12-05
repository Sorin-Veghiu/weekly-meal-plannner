import type { Catalog } from "../domain/Catalog";
import type { DietaryAdvisor, DietaryObservation } from "../domain/DietaryAdvisor";
import type { Lang, Localized } from "../domain/Localized";
import type { ItemPatch } from "../domain/ItemDoc";
import type { Aisle, ItemSeed } from "../domain/SeedTypes";
import { MealPlan } from "../domain/MealPlan";
import type { Preferences } from "../domain/Preferences";
import type { Favourites, RecipeFilter, RecipeMatch, RecipeQuery } from "../domain/RecipeQuery";
import type { RecipeResolver, ResolvedRecipe } from "../domain/RecipeResolver";
import { RecipeVariant } from "../domain/RecipeVariant";
import type { ShoppingLine, ShoppingListBuilder } from "../domain/ShoppingListBuilder";
import type { RenderedStep } from "../domain/Step";
import type { StepRenderer } from "../domain/StepRenderer";
import type { ChangeNotifier } from "./ChangeNotifier";
import { Week } from "../domain/Week";
import type { KcalEstimator } from "../domain/KcalEstimator";
import type { Unit } from "../domain/Quantity";
import { CookSession, STALE_MS, type CookData, type CookTimerData } from "../domain/CookSession";
import type { Clock, CookStore, LocalSlots, NutritionGateway, NutritionHit, SpaceGateway, SpaceInfo, BrowserPush, PushGateway, ItemStore, VariantSource, PlanReader, PlanStore, PreferencesStore, UserRecipeStore, VariantReader, VariantRepository } from "./ports";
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

  search(text: string, filter: RecipeFilter, lang: Lang, favs?: Favourites): RecipeMatch[] {
    const all = this.catalog.recipes.map((r) => this.resolve(r.id));
    return this.query.run(all, text, filter, lang, favs);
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

export type IngredientErrorCode = "empty_name" | "duplicate_name" | "in_use" | "unknown" | "cannot_merge";
export class IngredientError extends Error {
  constructor(readonly code: IngredientErrorCode) { super(code); }
}

export interface IngredientRow {
  id: string;
  name: Localized;
  aisle: Aisle;
  shelf: string;
  kcal100?: number;
  /** grams in one piece, when known */
  gramsPerPiece?: number;
  builtIn: boolean;
  /** changed from how it was built */
  edited: boolean;
  /** titles of the recipes that use it */
  usedIn: Localized[];
}

export interface IngredientInput { ro: string; en: string; aisle: Aisle; shelf: string; kcal100?: number; gramsPerPiece?: number }

/** The list of ingredients: rename them (every recipe follows), add new ones, delete the ones no recipe uses. */
export class IngredientService {
  constructor(
    private readonly catalog: Catalog,
    private readonly store: ItemStore,
    private readonly notifier: ChangeNotifier,
    private readonly variants: VariantRepository & VariantSource,
    private readonly userRecipes: UserRecipeStore,
    private readonly newId: () => string = () => `u-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  ) {}

  /** The recipes that use an ingredient, counting your own replacements (a slot you swapped no longer uses the old one). */
  private usage(id: string) {
    const swaps = new Map(this.variants.all().map((v) => [v.recipeId, v] as const));
    return this.catalog.usage(id, (recipeId, slot) => swaps.get(recipeId)?.swap(slot));
  }

  /**
   * Use another existing ingredient in one slot of one recipe. Your own recipes are edited for good;
   * for a built-in recipe it is part of your version (the original stays one tap away).
   */
  useInRecipe(recipeId: string, slot: string, itemId: string): void {
    if (!this.catalog.hasItem(itemId) || !this.catalog.hasRecipe(recipeId)) throw new IngredientError("unknown");
    const target = this.catalog.canon(itemId);
    const doc = this.userRecipes.all().find((d) => d.recipe.id === recipeId);
    if (doc && !doc.deleted) {
      if (!doc.recipe.ingredients.some((i) => i.slot === slot)) throw new IngredientError("unknown");
      const ingredients = doc.recipe.ingredients.map((i) => (i.slot === slot ? { ...i, item: target, omit: false } : i));
      this.userRecipes.save({ ...doc, recipe: { ...doc.recipe, ingredients } });
      this.variants.save(this.variants.get(recipeId).withSwap(slot, null));
    } else {
      this.variants.save(this.variants.get(recipeId).withRemoved(slot, false).withSwap(slot, target));
    }
    this.notifier.notify();
  }

  list(): IngredientRow[] {
    const docs = this.store.all();
    return this.catalog.itemIds.map((id) => {
      const i = this.catalog.item(id);
      const patch = docs.get(id)?.patch;
      return {
        id, name: i.name, aisle: i.aisle, shelf: i.shelf, kcal100: i.kcal100, gramsPerPiece: i.gramsPer?.pc,
        builtIn: this.catalog.isBuiltIn(id), edited: !!patch && Object.keys(patch).length > 0,
        usedIn: this.usage(id).map((r) => r.title)
      };
    });
  }

  /** Add an ingredient that future recipes can use. */
  add(input: IngredientInput): string {
    const v = this.validate(input, null);
    const id = this.newId();
    const created: ItemSeed = { name: v.name, aisle: input.aisle, shelf: input.shelf.trim().slice(0, 80) };
    if (v.kcal100 !== undefined) created.kcal100 = v.kcal100;
    if (v.gramsPerPiece !== undefined) created.gramsPer = { pc: v.gramsPerPiece };
    this.store.save(id, { created });
    this.notifier.notify();
    return id;
  }

  /** Rename or re-describe an ingredient. Recipes refer to it by id, so they all show the new name at once. */
  update(id: string, input: IngredientInput): void {
    if (!this.catalog.hasItem(id)) throw new IngredientError("unknown");
    const v = this.validate(input, id);
    const doc = this.store.all().get(id);
    const shelf = input.shelf.trim().slice(0, 80);
    if (doc?.created) {
      const created: ItemSeed = { ...doc.created, name: v.name, aisle: input.aisle, shelf };
      if (v.kcal100 !== undefined) created.kcal100 = v.kcal100; else delete created.kcal100;
      if (v.gramsPerPiece !== undefined) created.gramsPer = { ...created.gramsPer, pc: v.gramsPerPiece };
      this.store.save(id, { ...doc, created });
    } else {
      const patch: ItemPatch = { name: v.name, aisle: input.aisle, shelf };
      if (v.kcal100 !== undefined) patch.kcal100 = v.kcal100;
      if (v.gramsPerPiece !== undefined) patch.gramsPer = { ...this.catalog.item(id).gramsPer, pc: v.gramsPerPiece };
      if (doc?.patch?.aka) patch.aka = doc.patch.aka;
      this.store.save(id, { ...doc, patch });
    }
    this.notifier.notify();
  }

  /**
   * `from` and `into` are the same thing under two names (wrap / tortilla): every recipe that used `from`
   * now uses `into`, `from` is deleted, and searching or pasting its name still finds `into`.
   */
  merge(from: string, into: string): void {
    const target = this.catalog.canon(into);
    if (!this.catalog.hasItem(from) || !this.catalog.hasItem(target)) throw new IngredientError("unknown");
    if (this.catalog.canon(from) !== from || from === target || !this.catalog.itemIds.includes(target)) throw new IngredientError("cannot_merge");
    const gone = this.catalog.item(from), keep = this.catalog.item(target);
    const aka = [...new Set([...(keep.aka ?? []), gone.name.ro, gone.name.en, ...(gone.aka ?? [])]
      .filter((n) => n.trim() && ![keep.name.ro, keep.name.en].some((k) => k.toLowerCase() === n.toLowerCase())))].slice(0, 12);
    const docs = this.store.all();
    const keepDoc = docs.get(target);
    this.store.save(target, keepDoc?.created
      ? { ...keepDoc, created: { ...keepDoc.created, aka } }
      : { ...keepDoc, patch: { ...keepDoc?.patch, aka } });
    this.store.save(from, { ...docs.get(from), deleted: true, mergedInto: target });
    this.notifier.notify();
  }

  /** Back to the name and details the ingredient was built with. */
  reset(id: string): void {
    const doc = this.store.all().get(id);
    if (!doc?.patch) return;
    this.store.save(id, { ...doc, patch: {} });
    this.notifier.notify();
  }

  /** Only an ingredient no recipe uses can go. */
  remove(id: string): void {
    if (!this.catalog.hasItem(id)) throw new IngredientError("unknown");
    if (this.usage(id).length > 0) throw new IngredientError("in_use");
    this.store.save(id, { ...this.store.all().get(id), deleted: true });
    this.notifier.notify();
  }

  private validate(input: IngredientInput, selfId: string | null): { name: Localized; kcal100?: number; gramsPerPiece?: number } {
    const ro = input.ro.trim().slice(0, 80), en = input.en.trim().slice(0, 80);
    if (!ro && !en) throw new IngredientError("empty_name");
    // one language is enough: the other one reuses it
    const name = { ro: ro || en, en: en || ro };
    const norm = (x: string) => x.trim().toLowerCase();
    for (const id of this.catalog.itemIds) {
      if (id === selfId) continue;
      const other = this.catalog.item(id).name;
      if (norm(other.ro) === norm(name.ro) || norm(other.en) === norm(name.en)) throw new IngredientError("duplicate_name");
    }
    const k = input.kcal100;
    const g = input.gramsPerPiece;
    return {
      name,
      kcal100: k !== undefined && Number.isFinite(k) && k >= 0 && k <= 900 ? Math.round(k) : undefined,
      gramsPerPiece: g !== undefined && Number.isFinite(g) && g > 0 && g <= 5000 ? Math.round(g * 10) / 10 : undefined
    };
  }
}

export type NotificationState = "unsupported" | "needs-install" | "blocked" | "off" | "on";

/** Turning notifications on and off for this phone. */
export class NotificationService {
  constructor(private readonly browser: BrowserPush, private readonly server: PushGateway) {}

  /** What the Settings screen shows. "on" needs both this phone and the server to agree. */
  async state(): Promise<NotificationState> {
    const support = this.browser.support();
    if (support !== "ok") return support;
    if (this.browser.permission() === "denied") return "blocked";
    if (this.browser.permission() !== "granted" || !(await this.browser.current())) return "off";
    return "on";
  }

  /** Call from a tap. Asks permission, subscribes this phone and tells the server. */
  async enable(): Promise<NotificationState> {
    if (this.browser.support() !== "ok") return this.state();
    const permission = await this.browser.requestPermission();
    if (permission !== "granted") return permission === "denied" ? "blocked" : "off";
    const key = await this.server.publicKey();
    await this.server.register(await this.browser.subscribe(key));
    return "on";
  }

  /** Sends a test message to this person's phones. Re-registers this phone first so the server surely knows it. */
  async test(): Promise<"sent" | "failed" | "none"> {
    if (await this.browser.current()) await this.server.register(await this.browser.subscribe(await this.server.publicKey()));
    const results = await this.server.sendTest();
    if (!results.length) return "none";
    return results.some((r) => r.outcome === "sent") ? "sent" : "failed";
  }

  async disable(): Promise<NotificationState> {
    const endpoint = await this.browser.unsubscribe();
    if (endpoint) await this.server.unregister(endpoint).catch(() => undefined);
    return this.state();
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

/** "Cooking together" switched on for a recipe: from then on its progress lives in shared documents. */
export interface CookTogetherDoc { together: boolean; run: number; by: string; }
interface CookStepDoc { run: number; done: boolean; timer: CookTimerData | null; }
interface CookPresenceDoc { run: number; step: number; at: number; }
export interface CookPresence { who: string; step: number; at: number; }

/**
 * Cooking progress (done steps, running timers) for a recipe. Alone it stays on this device; "cook together" puts it in
 * the shared space, one document per step, so two people ticking different steps at the same moment never overwrite each other.
 */
export class CookService {
  constructor(
    private readonly slots: LocalSlots,
    private readonly shared: CookStore,
    private readonly notifier: ChangeNotifier,
    private readonly clock: Clock,
    private readonly email: () => string
  ) {}

  /** The name others see, the same one the server uses: the part of the address before the @. */
  me(): string { return this.email().split("@")[0] || "me"; }
  private meKey(): string { return this.me().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 20) || "me"; }

  private localKey(recipeId: string): string { return `cook-${recipeId}`; }

  private togetherDoc(recipeId: string): CookTogetherDoc | null {
    const d = this.shared.read(recipeId) as CookTogetherDoc | undefined;
    return d?.together && this.clock.now() - d.run <= STALE_MS ? d : null;
  }

  isTogether(recipeId: string): boolean { return this.togetherDoc(recipeId) !== null; }
  /** Who switched cooking together on. */
  startedBy(recipeId: string): string | null { return this.togetherDoc(recipeId)?.by ?? null; }

  session(recipeId: string): CookSession {
    const t = this.togetherDoc(recipeId);
    if (!t) return CookSession.fromJSON(this.slots.read(this.localKey(recipeId)) as Partial<CookData> | undefined, this.clock.now());
    const steps = this.shared.keys(`${recipeId}.s`).flatMap((k) => {
      const d = this.shared.read(k) as CookStepDoc | undefined;
      const step = Number(k.slice(recipeId.length + 2));
      return d && d.run === t.run && Number.isInteger(step) ? [{ step, done: d.done, timer: d.timer }] : [];
    });
    return CookSession.fromSteps(t.run, steps);
  }

  update(recipeId: string, fn: (s: CookSession, now: number, me: string) => CookSession): void {
    const before = this.session(recipeId);
    const after = fn(before, this.clock.now(), this.me());
    const t = this.togetherDoc(recipeId);
    if (t) this.writeSteps(recipeId, t.run, before, after);
    else this.slots.write(this.localKey(recipeId), after.toJSON());
    this.notifier.notify();
  }

  /** Only the steps that changed are written, so the other person's steps are left as they are. */
  private writeSteps(recipeId: string, run: number, before: CookSession, after: CookSession): void {
    for (const step of new Set([...before.touchedSteps, ...after.touchedSteps])) {
      const a = after.stepState(step), b = before.stepState(step);
      if (JSON.stringify(a) === JSON.stringify(b)) continue;
      this.shared.write(`${recipeId}.s${step}`, { run, ...a } satisfies CookStepDoc);
    }
  }

  /** Share this cook with the other person; what is already done and running comes along. */
  startTogether(recipeId: string): void {
    const now = this.clock.now();
    const current = this.session(recipeId);
    this.shared.write(recipeId, { together: true, run: now, by: this.me() } satisfies CookTogetherDoc);
    this.writeSteps(recipeId, now, CookSession.fresh(now), current);
    this.notifier.notify();
  }

  /** Back to cooking alone on this phone, keeping the progress so far. */
  stopTogether(recipeId: string): void {
    const t = this.togetherDoc(recipeId);
    if (!t) return;
    this.slots.write(this.localKey(recipeId), this.session(recipeId).toJSON());
    this.shared.write(recipeId, { ...t, together: false } satisfies CookTogetherDoc);
    this.notifier.notify();
  }

  /** Forget this cook (done, or starting over). Cooking together, it starts over for both. */
  restart(recipeId: string): void {
    const t = this.togetherDoc(recipeId);
    if (t) this.shared.write(recipeId, { ...t, run: Math.max(this.clock.now(), t.run + 1) } satisfies CookTogetherDoc);
    else this.slots.write(this.localKey(recipeId), CookSession.fresh(this.clock.now()).toJSON());
    this.notifier.notify();
  }

  /** The meal is cooked: next time starts from step 1 with nothing ticked. Cooking together ends for both. */
  finish(recipeId: string): void {
    const t = this.togetherDoc(recipeId);
    if (t) this.shared.write(recipeId, { ...t, together: false, run: Math.max(this.clock.now(), t.run + 1) } satisfies CookTogetherDoc);
    this.slots.write(this.localKey(recipeId), CookSession.fresh(this.clock.now()).toJSON());
    this.notifier.notify();
  }

  /** Tell the other person which step this phone shows. Written only when it changes. */
  present(recipeId: string, step: number): void {
    const t = this.togetherDoc(recipeId);
    if (!t) return;
    const key = `${recipeId}.p.${this.meKey()}`;
    const was = this.shared.read(key) as CookPresenceDoc | undefined;
    if (was?.run === t.run && was.step === step) return;
    this.shared.write(key, { run: t.run, step, at: this.clock.now() } satisfies CookPresenceDoc);
  }

  /** Where the others are, cooking together. */
  others(recipeId: string): CookPresence[] {
    const t = this.togetherDoc(recipeId);
    if (!t) return [];
    const prefix = `${recipeId}.p.`;
    return this.shared.keys(prefix).flatMap((k) => {
      const who = k.slice(prefix.length);
      const d = this.shared.read(k) as CookPresenceDoc | undefined;
      return d && d.run === t.run && who !== this.meKey() ? [{ who, step: d.step, at: d.at }] : [];
    });
  }
}

/**
 * Favourite recipes. Each person has their own list (one shared document each, so two people never overwrite each other);
 * in a shared space everyone's lists together make the common favourites.
 */
export class FavouriteService {
  constructor(
    private readonly store: CookStore,
    private readonly catalog: Catalog,
    private readonly notifier: ChangeNotifier,
    private readonly email: () => string
  ) {}

  private me(): string { return (this.email().split("@")[0] || "me").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || "me"; }

  private idsOf(key: string): string[] | undefined { return (this.store.read(key) as { ids?: string[] } | undefined)?.ids; }

  /** Until a person picks their own, the recipes marked as favourites in the app count as theirs. */
  mine(): Set<string> {
    return new Set(this.idsOf(this.me()) ?? this.catalog.recipes.filter((r) => r.isFavourite).map((r) => r.id));
  }

  isMine(recipeId: string): boolean { return this.mine().has(recipeId); }

  toggle(recipeId: string): boolean {
    const ids = this.mine();
    const on = !ids.has(recipeId);
    if (on) ids.add(recipeId); else ids.delete(recipeId);
    this.store.write(this.me(), { ids: [...ids] });
    this.notifier.notify();
    return on;
  }

  /** Who likes each recipe, everyone in the space (me included). */
  likedBy(): Map<string, string[]> {
    const out = new Map<string, string[]>();
    const add = (who: string, ids: Iterable<string>) => { for (const id of ids) out.set(id, [...(out.get(id) ?? []), who]); };
    const me = this.me();
    add(me, this.mine());
    for (const key of this.store.keys("")) if (key !== me) add(key, this.idsOf(key) ?? []);
    return out;
  }

  sets(): Favourites { return { mine: this.mine(), common: new Set(this.likedBy().keys()) }; }
}
