import type { Unit } from "./Quantity";

export interface ParsedIngredient {
  /** the line as pasted, for showing next to the interpretation */
  raw: string;
  amount: number | null;
  unit: Unit | null;
  name: string;
}

export interface ParsedRecipe {
  title: string;
  servings?: number;
  minutes?: number;
  ingredients: ParsedIngredient[];
  steps: string[];
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const UNICODE_FRACTIONS: Record<string, number> = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125 };

/** word → [unit, multiplier to that unit]. Keys are lower-case without diacritics. */
const UNIT_WORDS: Record<string, [Unit, number]> = {
  g: ["g", 1], gr: ["g", 1], gram: ["g", 1], grams: ["g", 1], grame: ["g", 1], kg: ["g", 1000], kilogram: ["g", 1000], kilograme: ["g", 1000],
  oz: ["g", 28], ounce: ["g", 28], ounces: ["g", 28], lb: ["g", 454], lbs: ["g", 454], pound: ["g", 454], pounds: ["g", 454],
  ml: ["ml", 1], cl: ["ml", 10], dl: ["ml", 100], l: ["ml", 1000], litre: ["ml", 1000], liter: ["ml", 1000], litri: ["ml", 1000], litru: ["ml", 1000],
  cup: ["ml", 240], cups: ["ml", 240], cana: ["ml", 240], cani: ["ml", 240],
  tsp: ["tsp", 1], teaspoon: ["tsp", 1], teaspoons: ["tsp", 1], lingurita: ["tsp", 1], lingurite: ["tsp", 1],
  tbsp: ["tbsp", 1], tablespoon: ["tbsp", 1], tablespoons: ["tbsp", 1], lingura: ["tbsp", 1], linguri: ["tbsp", 1],
  pinch: ["pinch", 1], pinches: ["pinch", 1], praf: ["pinch", 1],
  handful: ["handful", 1], handfuls: ["handful", 1], mana: ["handful", 1], maini: ["handful", 1],
  slice: ["slice", 1], slices: ["slice", 1], felie: ["slice", 1], felii: ["slice", 1],
  can: ["can", 1], cans: ["can", 1], tin: ["can", 1], tins: ["can", 1], conserva: ["can", 1], conserve: ["can", 1],
  clove: ["clove", 1], cloves: ["clove", 1], catel: ["clove", 1], catei: ["clove", 1],
  stalk: ["stalk", 1], stalks: ["stalk", 1], sprig: ["stalk", 1], sprigs: ["stalk", 1], fir: ["stalk", 1], fire: ["stalk", 1]
};

const ING_HEADING = /^(?:#+\s*)?(?:ingredients?|ingrediente(?:le)?|lista de ingrediente|ce ne trebuie|you(?:'| wi)ll need)\b[\s:.\-–]*$/i;
const STEP_HEADING = /^(?:#+\s*)?(?:instructions?|directions?|method|steps?|preparation|preparare|prepararea|mod de preparare|modul de preparare|metoda|instructiuni|pasi|how to make it)\b[\s:.\-–]*$/i;
const NOISE_HEADING = /^(?:#+\s*)?(?:notes?|nutrition|tips?|note|sfaturi|valori nutritionale)\b[\s:.\-–]*$/i;
const BULLET = /^[\s\-–—•*·▢☐◦▪‣✓]+/;
const TASTE = /\b(?:to taste|as needed|for serving|optional|după gust|dupa gust|pentru servire|la nevoie)(?![\p{L}])/giu;

const FRACTION_CHARS = Object.keys(UNICODE_FRACTIONS).join("");
const QTY = new RegExp(
  `^(\\d+[.,]?\\d*\\s+\\d+/\\d+|\\d+\\s*[${FRACTION_CHARS}]|[${FRACTION_CHARS}]|\\d+/\\d+|\\d+[.,]\\d+|\\d+)(?:\\s*[-–]\\s*(?:\\d+[.,]?\\d*|\\d+/\\d+))?`
);

function toNumber(s: string): number {
  const t = s.trim();
  const mixed = t.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const uni = t.match(new RegExp(`^(\\d*)\\s*([${FRACTION_CHARS}])$`));
  if (uni) return Number(uni[1] || 0) + UNICODE_FRACTIONS[uni[2]];
  const frac = t.match(/^(\d+)\/(\d+)$/);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  return Number(t.replace(",", "."));
}

/**
 * Turns pasted recipe text (English or Romanian, with or without headings) into a structured draft.
 * Pure and deterministic — no network, no AI. It is a best-effort reader; the user reviews the result.
 */
export class RecipeTextParser {
  parse(input: string): ParsedRecipe {
    const lines = input.replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+/g, " ").trim());
    const body: { text: string; mode: "ing" | "step" | null }[] = [];
    let mode: "ing" | "step" | null = null;
    let sawHeading = false;
    let skipping = false;
    let title = "";
    let servings: number | undefined;
    const times: { label: string; min: number }[] = [];

    for (const line of lines) {
      if (!line) continue;
      const bare = line.replace(/^[#*_\s]+|[*_\s]+$/g, "");
      if (ING_HEADING.test(bare)) { mode = "ing"; sawHeading = true; skipping = false; continue; }
      if (STEP_HEADING.test(bare)) { mode = "step"; sawHeading = true; skipping = false; continue; }
      if (NOISE_HEADING.test(bare)) { skipping = true; continue; }
      if (skipping) continue;

      const meta = this.meta(line);
      if (meta) {
        if (meta.servings !== undefined) servings = meta.servings;
        if (meta.time) times.push(meta.time);
        continue;
      }
      if (!title && mode === null && !this.looksLikeIngredient(line) && line.length <= 90) {
        title = line.replace(/^(?:title|titlu|recipe|reteta|rețeta|rețetă)\s*:\s*/i, "").replace(/^#+\s*/, "").replace(/[*_]/g, "").trim();
        continue;
      }
      body.push({ text: line, mode });
    }

    const ingredients: ParsedIngredient[] = [];
    const stepLines: string[] = [];
    let seenStep = false;
    for (const { text, mode: m } of body) {
      const kind = sawHeading ? (m ?? "ing") : this.guess(text, seenStep);
      if (kind === "ing") ingredients.push(this.ingredient(text));
      else { stepLines.push(text); seenStep = true; }
    }

    const total = times.find((t) => /total/i.test(t.label))?.min;
    const minutes = total ?? (times.length ? times.reduce((a, t) => a + t.min, 0) : undefined);
    return {
      title: title || "",
      servings: servings && servings > 0 && servings <= 24 ? servings : undefined,
      minutes: minutes && minutes > 0 && minutes <= 600 ? minutes : undefined,
      ingredients: ingredients.filter((i) => i.name),
      steps: this.steps(stepLines)
    };
  }

  /** Reads one ingredient line such as "1 1/2 cups rice, rinsed" or "2 linguri ulei de măsline". */
  ingredient(raw: string): ParsedIngredient {
    let rest = raw.replace(BULLET, "").trim();
    rest = rest.replace(/\([^)]*\)/g, " ").replace(TASTE, " ");
    rest = rest.split(/\s*[,;]\s*/)[0].replace(/\s+/g, " ").trim();
    let amount: number | null = null;
    let unit: Unit | null = null;
    const q = rest.match(QTY);
    if (q) {
      amount = toNumber(q[1]);
      rest = rest.slice(q[0].length).trim();
      const m = rest.match(/^([\p{L}]+)\.?\s*/u);
      const hit = m ? UNIT_WORDS[norm(m[1])] : undefined;
      if (m && hit) {
        unit = hit[0];
        amount = amount * hit[1];
        rest = rest.slice(m[0].length).trim();
      } else if (m && /^(?:of|de|din)$/i.test(m[1])) {
        rest = rest.slice(m[0].length).trim();
      }
      rest = rest.replace(/^(?:of|de)\s+/i, "");
    }
    if (amount !== null && !Number.isFinite(amount)) amount = null;
    const name = rest.replace(/^[\s\-–]+|[\s.\-–]+$/g, "");
    return { raw: raw.replace(BULLET, "").trim(), amount, unit, name };
  }

  private meta(line: string): { servings?: number; time?: { label: string; min: number } } | null {
    const s = line.replace(/[*_]/g, "");
    const sv = s.match(/^(?:servings?|serves|yield|makes|portions?|portii|porții|pentru)\s*[:\-]?\s*(\d+)/i)
      ?? s.match(/^(\d+)\s*(?:servings?|portii|porții|persoane|portions?)\s*$/i);
    if (sv) return { servings: Number(sv[1]) };
    const tm = s.match(/^(prep(?:aration)?(?: time)?|cook(?:ing)?(?: time)?|total(?: time)?|timp(?:ul)?(?: de [\p{L}]+)?|time)\s*[:\-]\s*(.+)$/iu);
    if (tm) {
      const min = this.minutesIn(tm[2]);
      if (min) return { time: { label: tm[1], min } };
    }
    return null;
  }

  /** "1 hr 15 min", "45 minutes", "2 ore" → minutes */
  minutesIn(text: string): number {
    let total = 0;
    for (const m of text.matchAll(/(\d+(?:[.,]\d+)?)\s*(hours?|hrs?|h|ore|ora|oră|minutes?|mins?|min|minute)\b/gi)) {
      const v = Number(m[1].replace(",", "."));
      total += /^(h|ho|hr|or)/i.test(m[2]) ? v * 60 : v;
    }
    return Math.round(total);
  }

  private looksLikeIngredient(line: string): boolean {
    return QTY.test(line.replace(BULLET, ""));
  }

  /** No headings: decide per line. */
  private guess(line: string, seenStep: boolean): "ing" | "step" {
    const bare = line.replace(BULLET, "");
    if (/^(?:step\s*)?\d+\s*[.):]\s+\S/i.test(bare) && !UNIT_WORDS[norm(bare.split(/\s+/)[1] ?? "")]) return "step";
    if (/^(?:pasul|step)\s+\d+/i.test(bare)) return "step";
    if (!seenStep && this.looksLikeIngredient(line) && line.length <= 80) return "ing";
    if (!seenStep && line.length <= 40 && !/[.!?]$/.test(line)) return "ing";
    return "step";
  }

  /** Strips numbering, joins wrapped lines of numbered lists, splits very long paragraphs. */
  private steps(lines: string[]): string[] {
    const numbered = /^(?:(?:step|pasul)\s*)?\d+\s*[.):\-]\s*/i;
    const anyNumbered = lines.some((l) => numbered.test(l.replace(BULLET, "")));
    const out: string[] = [];
    for (const l of lines) {
      const clean = l.replace(BULLET, "");
      if (anyNumbered && !numbered.test(clean) && out.length) out[out.length - 1] += " " + clean;
      else out.push(clean.replace(numbered, "").trim());
    }
    return out.flatMap((s) => this.split(s)).map((s) => s.replace(/\{|\}/g, "")).filter((s) => s.length > 1);
  }

  private split(text: string): string[] {
    if (text.length <= 220) return [text];
    const sentences = text.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) ?? [text];
    const chunks: string[] = [];
    let cur = "";
    for (const s of sentences.map((x) => x.trim())) {
      if (cur && (cur + " " + s).length > 200) { chunks.push(cur); cur = s; } else cur = cur ? `${cur} ${s}` : s;
    }
    if (cur) chunks.push(cur);
    return chunks;
  }
}
