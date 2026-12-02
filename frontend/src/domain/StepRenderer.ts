import type { Catalog } from "./Catalog";
import type { CookingMethodRegistry } from "./cooking/CookingMethodRegistry";
import { L } from "./cooking/CookingMethodStrategy";
import { joinNatural, type Lang, type Localized } from "./Localized";
import { NO_SIDE } from "./Recipe";
import type { ResolvedIngredient, ResolvedRecipe } from "./RecipeResolver";
import type { RenderedStep, StepDraft } from "./Step";

/**
 * Turns a resolved recipe into beginner-ready steps in one language:
 * expands @protein/@side via cooking strategies, fills {tokens},
 * skips steps for left-out ingredients, applies the user's text edits,
 * and prepends a "get ready" step listing every tool.
 */
export class StepRenderer {
  constructor(private readonly catalog: Catalog, private readonly methods: CookingMethodRegistry) {}

  render(r: ResolvedRecipe, lang: Lang): RenderedStep[] {
    const drafts: { key: string; draft: StepDraft }[] = [];
    r.recipe.steps.forEach((entry, i) => {
      if (entry === "@protein") {
        this.proteinDrafts(r).forEach((d, j) => drafts.push({ key: `p${j}`, draft: d }));
      } else if (entry === "@side") {
        this.sideDrafts(r).forEach((d, j) => drafts.push({ key: `c${j}`, draft: d }));
      } else {
        if (entry.requires && !this.present(r, entry.requires)) return;
        drafts.push({ key: `s${i}`, draft: entry });
      }
    });

    const steps = drafts.map(({ key, draft }) => this.toRendered(key, draft, r, lang));
    return [this.intro(steps, r, lang), ...steps];
  }

  private proteinDrafts(r: ResolvedRecipe): StepDraft[] {
    const p = r.recipe.protein;
    if (!p || !r.proteinId) return [];
    const item = this.catalog.item(r.proteinId);
    const ing = this.ingredient(r, "protein");
    if (!item.protein || !ing) return [];
    return this.methods.get(item.protein.method).steps({
      itemName: item.name, quantity: ing.quantity, minutes: item.protein.minutes,
      seasoning: p.seasoning, herb: r.recipe.side?.herb ?? L("", "")
    });
  }

  private sideDrafts(r: ResolvedRecipe): StepDraft[] {
    if (!r.sideId || r.sideId === NO_SIDE) return [];
    const item = this.catalog.item(r.sideId);
    const ing = this.ingredient(r, "side");
    if (!item.side || !ing) return [];
    return this.methods.get(item.side.method).steps({
      itemName: item.name, quantity: ing.quantity, minutes: item.side.minutes,
      seasoning: L("", ""), herb: r.recipe.side?.herb ?? L("cimbru", "thyme")
    });
  }

  private toRendered(key: string, d: StepDraft, r: ResolvedRecipe, lang: Lang): RenderedStep {
    const fill = (t?: Localized) => (t ? this.fillTokens(t[lang], r, lang) : undefined);
    const original = fill(d.text) ?? "";
    const note = r.variant.stepNote(key);
    return {
      key,
      title: fill(d.title) ?? "",
      text: note ?? original,
      originalText: original,
      edited: note !== undefined,
      tools: (d.tools ?? []).map((t) => this.catalog.tool(t)[lang]),
      heat: d.heat, ovenC: d.ovenC, timerMin: d.timer,
      done: fill(d.done), why: fill(d.why), safety: fill(d.safety)
    };
  }

  private intro(steps: RenderedStep[], r: ResolvedRecipe, lang: Lang): RenderedStep {
    const tools = [...new Set(steps.flatMap((s) => s.tools))];
    const oven = steps.find((s) => s.ovenC);
    const text = lang === "ro"
      ? `Citește toți pașii o dată, până la capăt. Spală-ți mâinile. Scoate pe blat toate ingredientele din listă (pentru ${r.servings} ${r.servings === 1 ? "persoană" : "persoane"}) și ustensilele de mai jos.${oven ? " Rețeta folosește cuptorul — îl pornești la primul pas." : ""}`
      : `Read all the steps once, to the end. Wash your hands. Put every ingredient from the list (for ${r.servings} ${r.servings === 1 ? "person" : "people"}) and the tools below out on the counter.${oven ? " This recipe uses the oven — you switch it on in the first step." : ""}`;
    return {
      key: "intro", title: lang === "ro" ? "Pregătește-te" : "Get ready", text, originalText: text, edited: false, tools,
      why: lang === "ro" ? "Când totul e la îndemână, nu arde nimic cât cauți ceva prin dulap." : "With everything at hand, nothing burns while you search a cupboard."
    };
  }

  private ingredient(r: ResolvedRecipe, slot: string): ResolvedIngredient | undefined {
    return r.ingredients.find((i) => i.slot === slot);
  }

  private present(r: ResolvedRecipe, slot: string): boolean {
    const i = this.ingredient(r, slot);
    return !!i && !i.omitted;
  }

  private name(i: ResolvedIngredient, lang: Lang): string {
    if (i.customName) return i.customName;
    return i.itemId ? this.catalog.itemName(i.itemId, lang).toLowerCase() : "";
  }

  fillTokens(text: string, r: ResolvedRecipe, lang: Lang): string {
    return text.replace(/\{(\w+)(?::([\w,]+))?\}/g, (whole, kind: string, arg?: string) => {
      const ing = arg ? this.ingredient(r, arg) : undefined;
      switch (kind) {
        case "protein": { const p = this.ingredient(r, "protein"); return p ? this.name(p, lang) : ""; }
        case "side": { const s = this.ingredient(r, "side"); return s ? this.name(s, lang) : ""; }
        case "withSide": {
          const s = this.ingredient(r, "side");
          if (!s) return "";
          return lang === "ro" ? `, cu ${this.name(s, lang)} alături` : `, with ${this.name(s, lang)} on the side`;
        }
        case "ing": return ing && !ing.omitted ? this.name(ing, lang) : "";
        case "qty": return ing ? ing.quantity.format(lang) : "";
        case "prep": {
          if (!ing || ing.omitted) return "";
          const prep = ing.itemId ? this.catalog.item(ing.itemId).prep : undefined;
          if (prep) return prep[lang];
          return lang === "ro" ? `Spală și taie ${this.name(ing, lang)} în bucăți mici.` : `Wash and cut the ${this.name(ing, lang)} into bite-sized pieces.`;
        }
        case "opt": {
          if (!ing || ing.omitted) return "";
          const q = ing.quantity.isToTaste ? "" : `${ing.quantity.format(lang)} `;
          return lang === "ro" ? `, plus ${q}${this.name(ing, lang)}` : `, plus ${q}${this.name(ing, lang)}`;
        }
        case "list": {
          const names = (arg ?? "").split(",").map((s) => this.ingredient(r, s))
            .filter((i): i is ResolvedIngredient => !!i && !i.omitted).map((i) => this.name(i, lang));
          return joinNatural(names, lang);
        }
        default: return whole;
      }
    });
  }
}
