import type { Catalog } from "./Catalog";
import type { Localized } from "./Localized";
import type { ParsedRecipe, RecipeTextParser } from "./RecipeTextParser";
import type { Unit } from "./Quantity";
import type { Aisle, IngredientSeed, IrritantTag, ItemSeed, RecipeSeed, StepSeed } from "./SeedTypes";
import type { UserRecipeDoc } from "./UserRecipe";

export interface DraftIngredient {
  amount: number | null;
  unit: Unit | null;
  name: string;
  /** a known catalog ingredient, or null to keep it as the user's own */
  itemId: string | null;
  raw?: string;
}

export interface DraftStep {
  text: string;
  /** minutes, taken from the text ("simmer 10 minutes") */
  timer?: number;
}

/** Editable middle step between pasted text and a saved recipe. */
export interface RecipeDraft {
  title: string;
  servings: number;
  minutes: number;
  ingredients: DraftIngredient[];
  steps: DraftStep[];
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const singular = (w: string) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
const words = (s: string) => norm(s).split(" ").filter(Boolean).map(singular);

const AISLE_HINTS: [Aisle, RegExp][] = [
  ["meat", /\b(chicken|pui|beef|vita|pork|porc|mince|minced|carne|turkey|curcan|fish|peste|salmon|somon|tuna|ton|sausage|carnati)\b/],
  ["dairy", /\b(milk|lapte|cheese|branza|yogurt|yoghurt|iaurt|cream|smantana|butter|unt|egg|ou|oua|mozzarella|parmesan|kefir)\b/],
  ["bakery", /\b(bread|paine|pita|lipie|tortilla|bun|baguette|chifla)\b/],
  ["produce", /\b(onion|ceapa|carrot|morcov|potato|cartof|pepper|ardei|cucumber|castravete|lettuce|salata|spinach|spanac|zucchini|dovlecel|broccoli|cabbage|varza|apple|mar|banana|herb|parsley|patrunjel|dill|marar|basil|busuioc|mushroom|ciuperc|pea|mazare|bean|fasole|corn|porumb|celery|telina|leek|praz)\b/],
  ["frozen", /\b(frozen|congelat)\b/]
];

const IRRITANT_HINTS: [IrritantTag, RegExp][] = [
  ["garlic", /\b(garlic|usturoi)\b/],
  ["tomato", /\b(tomato|tomatoes|rosii|rosie|ketchup|passata)\b/],
  ["citrus", /\b(lemon|lime|orange|grapefruit|lamaie|lamai|portocal|grapefruit)\b/],
  ["vinegar", /\b(vinegar|otet)\b/],
  ["mustard", /\b(mustard|mustar)\b/],
  ["chili", /\b(chili|chilli|cayenne|jalapeno|ardei iute|ardei picant)\b/],
  ["onion", /\b(onion|ceapa)\b/]
];

/**
 * Turns parsed text into an editable draft (matching ingredients to the catalog),
 * and a reviewed draft into a stored recipe. No I/O.
 */
export class UserRecipeBuilder {
  constructor(private readonly catalog: Catalog, private readonly parser: RecipeTextParser) {}

  draftFrom(text: string, fallbackTitle: string): RecipeDraft {
    const p: ParsedRecipe = this.parser.parse(text);
    const steps: DraftStep[] = p.steps.map((s) => ({ text: s, timer: this.timer(s) }));
    const timers = steps.reduce((a, s) => a + (s.timer ?? 0), 0);
    return {
      title: p.title || fallbackTitle,
      servings: p.servings ?? 2,
      minutes: p.minutes ?? Math.min(180, Math.max(15, timers + 10)),
      ingredients: p.ingredients.map((i) => ({ amount: i.amount, unit: i.unit, name: i.name, itemId: this.match(i.name), raw: i.raw })),
      steps
    };
  }

  /** Best known ingredient for a free-text name, or null. Prefers the longest matching name. */
  match(name: string): string | null {
    const w = words(name);
    if (!w.length) return null;
    const text = ` ${w.join(" ")} `;
    let best: { id: string; score: number } | null = null;
    for (const id of this.catalog.itemIds) {
      for (const lang of ["ro", "en"] as const) {
        const candidate = words(this.catalog.itemName(id, lang).replace(/\([^)]*\)/g, " ")).join(" ");
        if (!candidate) continue;
        if (text.includes(` ${candidate} `)) {
          // the whole item name appears in the line: exact match beats containment
          const score = candidate.length + (candidate === w.join(" ") ? 100 : 0);
          if (!best || score > best.score) best = { id, score };
        }
      }
    }
    return best?.id ?? null;
  }

  timer(text: string): number | undefined {
    const m = text.match(/(\d+)(?:\s*[-–]\s*(\d+))?\s*(hours?|hrs?|ore|minutes?|mins?|minute)\b/i);
    if (!m) return undefined;
    const v = Number(m[2] ?? m[1]);
    const min = /^(h|or)/i.test(m[3]) ? v * 60 : v;
    return min >= 1 && min <= 180 ? Math.round(min) : undefined;
  }

  build(draft: RecipeDraft, id: string): UserRecipeDoc {
    const items: Record<string, ItemSeed> = {};
    const used = new Set<string>();
    const ingredients: IngredientSeed[] = [];
    draft.ingredients.filter((i) => i.name.trim()).forEach((d, n) => {
      let item = d.itemId && this.catalog.hasItem(d.itemId) ? d.itemId : null;
      if (!item) {
        item = this.ownItemId(d.name, used);
        items[item] = this.ownItem(d.name);
      }
      used.add(item);
      ingredients.push({ slot: `i${n + 1}`, item, amount: d.amount, unit: d.unit });
    });

    const steps: StepSeed[] = draft.steps.filter((s) => s.text.trim()).map((s, n) => ({
      title: { ro: `Pasul ${n + 1}`, en: `Step ${n + 1}` },
      // The user's wording is kept as written, in both languages.
      text: { ro: s.text.trim(), en: s.text.trim() },
      timer: s.timer
    }));

    const title = draft.title.trim();
    const recipe: RecipeSeed = {
      id,
      source: "X",
      minutes: Math.max(1, Math.round(draft.minutes)),
      kcalPerServing: 0,
      baseServings: Math.max(1, Math.round(draft.servings)),
      favourite: false,
      title: { ro: title, en: title },
      tags: ["mine"],
      ingredients,
      steps,
      suggestedSides: []
    };
    return { recipe, items };
  }

  private ownItemId(name: string, taken: Set<string>): string {
    const base = "u-" + (norm(name).replace(/ /g, "-").slice(0, 40) || "item");
    let id = base;
    for (let n = 2; taken.has(id) || this.catalog.hasItem(id); n++) id = `${base}-${n}`;
    return id;
  }

  private ownItem(name: string): ItemSeed {
    const n = ` ${norm(name)} `;
    const localized: Localized = { ro: name.trim(), en: name.trim() };
    return {
      name: localized,
      aisle: AISLE_HINTS.find(([, re]) => re.test(n))?.[0] ?? "pantry",
      shelf: name.trim(),
      irritant: IRRITANT_HINTS.find(([, re]) => re.test(n))?.[0]
    };
  }
}
