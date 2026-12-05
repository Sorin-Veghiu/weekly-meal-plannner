import type { Catalog } from "../domain/Catalog";
import type { ItemDoc } from "../domain/ItemDoc";
import type { Localized } from "../domain/Localized";
import { MEALS, MealPlan, SLOTS, dayOf, mealOf, type MealPlanData } from "../domain/MealPlan";
import type { RecipeVariantData } from "../domain/RecipeVariant";
import type { UserRecipeDoc } from "../domain/UserRecipe";
import type { Week } from "../domain/Week";
import { Week as WeekClass } from "../domain/Week";
import type { StoredDocument } from "./ports";

/** One thing somebody changed, in words both people can read: "Tuesday, dinner: Pan chicken". */
export interface Described extends Localized {
  /** a later change on the same topic replaces this one, so toggling something twice reads as one entry */
  topic: string;
  /** where in the app to look (hash route, e.g. "/#/plan") */
  url: string;
  /** shopping ticks pile up into one entry ("ticked 5 items"): the net number so far */
  ticks?: number;
}

const DAYS: Localized[] = [
  { ro: "Luni", en: "Monday" }, { ro: "Marți", en: "Tuesday" }, { ro: "Miercuri", en: "Wednesday" }, { ro: "Joi", en: "Thursday" },
  { ro: "Vineri", en: "Friday" }, { ro: "Sâmbătă", en: "Saturday" }, { ro: "Duminică", en: "Sunday" }
];
const MEAL: Record<(typeof MEALS)[number], Localized> = {
  breakfast: { ro: "mic dejun", en: "breakfast" }, lunch: { ro: "prânz", en: "lunch" }, dinner: { ro: "cină", en: "dinner" }
};
const both = (f: (l: "ro" | "en") => string): Localized => ({ ro: f("ro"), en: f("en") });

/** Text for "N items ticked off". `n` below zero means items were unticked. */
export function tickText(n: number): Localized {
  const a = Math.abs(n);
  return n >= 0
    ? { ro: `Lista de cumpărături: ${a} ${a === 1 ? "articol bifat" : "articole bifate"}`, en: `Shopping list: ${a} ${a === 1 ? "item" : "items"} ticked off` }
    : { ro: `Lista de cumpărături: ${a} ${a === 1 ? "articol debifat" : "articole debifate"}`, en: `Shopping list: ${a} ${a === 1 ? "item" : "items"} unticked` };
}

/** Works out, from a document before and after a change, what a person did. Pure reading: changes nothing. */
export class ChangeDescriber {
  constructor(private readonly catalog: Catalog) {}

  describe(doc: StoredDocument, prev: StoredDocument | undefined): Described[] {
    switch (doc.kind) {
      case "plan": return this.plan(doc, prev);
      case "variant": return this.variant(doc, prev);
      case "recipe": return this.recipe(doc, prev);
      case "item": return this.item(doc, prev);
      case "cook": return this.cook(doc, prev);
      case "proposal": return this.proposal(doc, prev);
      default: return [];
    }
  }

  private recipeTitle(id: string): Localized {
    try { return this.catalog.recipe(id).title; } catch { return { ro: id, en: id }; }
  }

  private itemName(key: string): Localized {
    if (key.startsWith("custom:")) { const n = key.slice(7); return { ro: n, en: n }; }
    try { const n = this.catalog.item(key).name; return n; } catch { return { ro: key, en: key }; }
  }

  private plan(doc: StoredDocument, prev: StoredDocument | undefined): Described[] {
    const week = WeekClass.parse(doc.key.slice(1)) as Week | null;
    if (!doc.key.startsWith("w") || !week) return [];
    const after = MealPlan.fromJSON(doc.data as MealPlanData);
    const before = MealPlan.fromJSON(prev?.data as MealPlanData | undefined);
    const out: Described[] = [];

    for (let slot = 0; slot < SLOTS; slot++) {
      const a = after.entry(slot), b = before.entry(slot);
      if (a?.recipeId === b?.recipeId && a?.servings === b?.servings) continue;
      const where = both((l) => `${DAYS[dayOf(slot)]![l]}, ${MEAL[MEALS[mealOf(slot)]!]![l]}`);
      const topic = `plan:${week.key}:${slot}`;
      const url = "/#/plan";
      if (a) {
        const title = this.recipeTitle(a.recipeId);
        const what = a.recipeId === b?.recipeId
          ? both((l) => `${title[l]} (${a.servings} ${l === "ro" ? "porții" : "servings"})`)
          : both((l) => title[l]);
        out.push({ topic, url, ...both((l) => `${where[l]}: ${what[l]}`) });
      } else if (b) {
        const title = this.recipeTitle(b.recipeId);
        out.push({ topic, url, ...both((l) => `${where[l]}: ${l === "ro" ? "a scos" : "removed"} ${title[l]}`) });
      }
    }

    // shopping list
    const url = "/#/shop";
    const ticks = Object.keys(after.toJSON().checked).filter((k) => after.isChecked(k) && !before.isChecked(k)).length
      - Object.keys(before.toJSON().checked).filter((k) => before.isChecked(k) && !after.isChecked(k)).length;
    if (ticks !== 0) out.push({ topic: `ticks:${week.key}`, url, ticks, ...tickText(ticks) });
    const had = new Set(before.extras.map((e) => e.id));
    for (const e of after.extras.filter((x) => !had.has(x.id))) {
      out.push({ topic: `extra:${e.id}`, url, ...both((l) => (l === "ro" ? `Lista de cumpărături: a adăugat „${e.name}”` : `Shopping list: added “${e.name}”`)) });
    }
    const now = new Set(after.extras.map((e) => e.id));
    for (const e of before.extras.filter((x) => !now.has(x.id))) {
      out.push({ topic: `extra:${e.id}`, url, ...both((l) => (l === "ro" ? `Lista de cumpărături: a șters „${e.name}”` : `Shopping list: removed “${e.name}”`)) });
    }
    return out;
  }

  private variant(doc: StoredDocument, prev: StoredDocument | undefined): Described[] {
    const a = doc.data as RecipeVariantData, b = (prev?.data ?? {}) as Partial<RecipeVariantData>;
    // nothing written yet and "empty" are the same thing
    const norm = (x: unknown) => (x === undefined || x === null || (typeof x === "object" && Object.keys(x as object).length === 0) ? "null" : JSON.stringify(x));
    const same = (x: unknown, y: unknown) => norm(x) === norm(y);
    const parts: Localized[] = [];
    if (!same(a.amounts, b.amounts) || !same(a.choices, b.choices) || !same(a.removed, b.removed) || !same(a.swaps, b.swaps) || !same(a.custom, b.custom)) {
      parts.push({ ro: "ingredientele", en: "the ingredients" });
    }
    if (!same(a.stepNotes, b.stepNotes)) parts.push({ ro: "pașii", en: "the steps" });
    if (a.servings !== b.servings) parts.push({ ro: "numărul de porții", en: "the servings" });
    if (a.protein !== b.protein || a.side !== b.side) parts.push({ ro: "varianta (proteina/garnitura)", en: "the version (protein/side)" });
    if (!parts.length) return [];
    const title = this.recipeTitle(a.recipeId);
    const list = (l: "ro" | "en") => parts.map((p) => p[l]).join(l === "ro" ? ", " : ", ");
    return [{ topic: `variant:${a.recipeId}`, url: `/#/recipe/${encodeURIComponent(a.recipeId)}`,
      ...both((l) => (l === "ro" ? `${title[l]}: a modificat ${list(l)}` : `${title[l]}: changed ${list(l)}`)) }];
  }

  private recipe(doc: StoredDocument, prev: StoredDocument | undefined): Described[] {
    const a = doc.data as UserRecipeDoc, b = prev?.data as UserRecipeDoc | undefined;
    const title = a.recipe.title;
    const url = a.deleted ? "/#/" : `/#/recipe/${encodeURIComponent(a.recipe.id)}`;
    const verb = a.deleted ? { ro: "a șters rețeta", en: "deleted the recipe" } : !b || b.deleted ? { ro: "a adăugat rețeta", en: "added the recipe" } : { ro: "a modificat rețeta", en: "changed the recipe" };
    return [{ topic: `recipe:${a.recipe.id}`, url, ...both((l) => `${verb[l]} ${title[l]}`.replace(/^./, (c) => c.toUpperCase())) }];
  }

  private proposal(doc: StoredDocument, prev: StoredDocument | undefined): Described[] {
    const a = doc.data as { week: string; slot: number; recipeId: string; status: string; at: number };
    const b = prev?.data as { status?: string; at?: number } | undefined;
    const fresh = a.status === "open" && (!b || b.at !== a.at || b.status !== "open");
    if (!fresh && a.status === b?.status) return [];
    const title = this.recipeTitle(a.recipeId);
    const where = both((l) => `${DAYS[dayOf(a.slot)]![l]}, ${MEAL[MEALS[mealOf(a.slot)]!]![l]}`);
    const text: Record<string, Localized> = {
      open: both((l) => (l === "ro" ? `Propune ${title.ro} pentru ${where.ro.toLowerCase()} — accepți?` : `Suggests ${title.en} for ${where.en} — OK?`)),
      accepted: both((l) => (l === "ro" ? `A acceptat ${title.ro} pentru ${where.ro.toLowerCase()}` : `Accepted ${title.en} for ${where.en}`)),
      declined: both((l) => (l === "ro" ? `A refuzat ${title.ro} pentru ${where.ro.toLowerCase()}` : `Declined ${title.en} for ${where.en}`)),
      withdrawn: both((l) => (l === "ro" ? `A retras propunerea ${title.ro} pentru ${where.ro.toLowerCase()}` : `Withdrew the suggestion of ${title.en} for ${where.en}`))
    };
    const t = text[a.status];
    if (!t) return [];
    // "accepted" shares its topic with the plan change it causes, so the history shows only the answer
    const topic = a.status === "accepted" ? `plan:${a.week}:${a.slot}` : `proposal:${doc.key}`;
    return [{ topic, url: "/#/plan", ...t }];
  }

  /** Only switching "cook together" on is news; ticking steps and timers is not. */
  private cook(doc: StoredDocument, prev: StoredDocument | undefined): Described[] {
    if (doc.key.includes(".")) return [];
    const a = doc.data as { together?: boolean; run?: number }, b = prev?.data as { together?: boolean; run?: number } | undefined;
    if (!a.together || (b?.together && b.run === a.run)) return [];
    const title = this.recipeTitle(doc.key);
    return [{ topic: `cook:${doc.key}`, url: `/#/cook/${encodeURIComponent(doc.key)}`,
      ro: `Gătește acum ${title.ro} — deschide ca să gătiți împreună`, en: `Cooking ${title.en} now — open to cook together` }];
  }

  private item(doc: StoredDocument, prev: StoredDocument | undefined): Described[] {
    const a = doc.data as ItemDoc, b = prev?.data as ItemDoc | undefined;
    const name = this.itemName(doc.key);
    const url = "/#/ingredients";
    let what: Localized;
    if (a.mergedInto && !b?.mergedInto) {
      const into = this.itemName(a.mergedInto);
      what = both((l) => (l === "ro" ? `a unit ${name[l]} cu ${into[l]}` : `merged ${name[l]} into ${into[l]}`));
    } else if (a.deleted && !b?.deleted) what = both((l) => (l === "ro" ? `a șters ${name[l]}` : `deleted ${name[l]}`));
    else if (a.created && !b?.created) what = both((l) => (l === "ro" ? `a adăugat ${name[l]}` : `added ${name[l]}`));
    else if (JSON.stringify(a.patch ?? null) !== JSON.stringify(b?.patch ?? null)) what = both((l) => (l === "ro" ? `a modificat ${name[l]}` : `changed ${name[l]}`));
    else return [];
    return [{ topic: `item:${doc.key}`, url, ...both((l) => `${l === "ro" ? "Ingredient" : "Ingredient"}: ${what[l]}`) }];
  }
}
