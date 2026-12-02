import type { Lang } from "./Localized";

export type Unit =
  | "g" | "ml" | "pc" | "tsp" | "tbsp" | "pinch" | "handful"
  | "slice" | "can" | "clove" | "stalk";

const UNIT_LABELS: Record<Unit, { ro: [string, string]; en: [string, string] }> = {
  g: { ro: ["g", "g"], en: ["g", "g"] },
  ml: { ro: ["ml", "ml"], en: ["ml", "ml"] },
  pc: { ro: ["", ""], en: ["", ""] },
  tsp: { ro: ["linguriță", "lingurițe"], en: ["tsp", "tsp"] },
  tbsp: { ro: ["lingură", "linguri"], en: ["tbsp", "tbsp"] },
  pinch: { ro: ["praf", "prafuri"], en: ["pinch", "pinches"] },
  handful: { ro: ["mână", "mâini"], en: ["handful", "handfuls"] },
  slice: { ro: ["felie", "felii"], en: ["slice", "slices"] },
  can: { ro: ["conservă", "conserve"], en: ["can", "cans"] },
  clove: { ro: ["cățel", "căței"], en: ["clove", "cloves"] },
  stalk: { ro: ["fir", "fire"], en: ["stalk", "stalks"] }
};

/** Units that only make sense in halves (half an onion, half a can). */
const HALF_STEP: ReadonlySet<Unit> = new Set(["tsp", "tbsp", "pinch", "handful", "can", "pc"]);
/** Units that must be whole numbers (you can't buy 2.5 cloves… well, you can, but a beginner shouldn't). */
const WHOLE: ReadonlySet<Unit> = new Set(["slice", "clove", "stalk"]);

const FRACTIONS: Record<string, string> = { "0.25": "¼", "0.5": "½", "0.75": "¾" };

/**
 * Value object: an amount with a unit. Immutable; scaling returns a new instance
 * rounded to something a person can actually measure in a kitchen.
 */
export class Quantity {
  private constructor(readonly amount: number | null, readonly unit: Unit | null) {}

  static of(amount: number | null, unit: Unit | null): Quantity {
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) {
      throw new RangeError(`Invalid amount: ${amount}`);
    }
    return new Quantity(amount, unit);
  }

  /** "To taste" — salt, pepper: never scaled, never summed. */
  static toTaste(): Quantity {
    return new Quantity(null, null);
  }

  get isToTaste(): boolean {
    return this.amount === null;
  }

  scale(factor: number): Quantity {
    if (this.amount === null || factor === 1) return this;
    return new Quantity(Quantity.round(this.amount * factor, this.unit), this.unit);
  }

  withAmount(amount: number): Quantity {
    return Quantity.of(amount, this.unit);
  }

  canAdd(other: Quantity): boolean {
    return !this.isToTaste && !other.isToTaste && this.unit === other.unit;
  }

  add(other: Quantity): Quantity {
    if (!this.canAdd(other)) throw new Error(`Cannot add ${other.unit} to ${this.unit}`);
    return new Quantity(Quantity.round((this.amount ?? 0) + (other.amount ?? 0), this.unit, false), this.unit);
  }

  format(lang: Lang): string {
    if (this.amount === null) return lang === "ro" ? "după gust" : "to taste";
    const n = Quantity.formatNumber(this.amount);
    if (!this.unit || this.unit === "pc") return n;
    const [one, many] = UNIT_LABELS[this.unit][lang];
    const label = this.amount <= 1 ? one : many;
    return `${n} ${label}`;
  }

  /** Unit label alone, e.g. "g", "linguri", "handfuls"; empty for pieces. */
  unitLabel(lang: Lang): string {
    if (!this.unit || this.unit === "pc") return "";
    const [one, many] = UNIT_LABELS[this.unit][lang];
    return (this.amount ?? 0) <= 1 ? one : many;
  }

  toJSON(): { amount: number | null; unit: Unit | null } {
    return { amount: this.amount, unit: this.unit };
  }

  static round(value: number, unit: Unit | null, enforceMinimum = true): number {
    let r: number;
    if (unit === "g" || unit === "ml") {
      r = value >= 100 ? Math.round(value / 10) * 10 : Math.round(value / 5) * 5;
      if (enforceMinimum) r = Math.max(r, 5);
    } else if (unit && WHOLE.has(unit)) {
      r = Math.round(value);
      if (enforceMinimum) r = Math.max(r, 1);
    } else if (unit && HALF_STEP.has(unit)) {
      r = value < 1 ? Math.round(value * 4) / 4 : Math.round(value * 2) / 2;
      if (enforceMinimum) r = Math.max(r, 0.25);
    } else {
      r = Math.round(value * 100) / 100;
    }
    return r;
  }

  private static formatNumber(n: number): string {
    const whole = Math.floor(n);
    const frac = +(n - whole).toFixed(2);
    const f = FRACTIONS[String(frac)];
    if (f) return whole ? `${whole}${f}` : f;
    return String(+n.toFixed(2));
  }
}
