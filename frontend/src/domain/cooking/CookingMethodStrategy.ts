import type { Localized } from "../Localized";
import type { Quantity } from "../Quantity";
import type { StepDraft } from "../Step";

export interface CookingContext {
  itemName: Localized;
  quantity: Quantity;
  /** minutes from the catalog (per side for chops/steaks, total for strips/mince) */
  minutes: number;
  seasoning: Localized;
  herb: Localized;
}

/**
 * Open/Closed: each way of cooking a protein or side is its own strategy.
 * Adding a new cut means adding a class and registering it — nothing else changes.
 */
export interface CookingMethodStrategy {
  readonly method: string;
  steps(ctx: CookingContext): StepDraft[];
}

export const L = (ro: string, en: string): Localized => ({ ro, en });

/** Format a quantity into both languages at once. */
export const qL = (q: Quantity): Localized => ({ ro: q.format("ro"), en: q.format("en") });

/** Lower-case a localized name for use mid-sentence. */
export const lower = (n: Localized): Localized => ({ ro: n.ro.toLowerCase(), en: n.en.toLowerCase() });

/** Seasoning phrase or an empty string when the recipe has none (smoked meats). */
export const seasonWith = (s: Localized): Localized =>
  s.ro ? { ro: ` și condimentează cu ${s.ro}`, en: ` and season with ${s.en}` } : { ro: "", en: "" };

export const RAW_MEAT_SAFETY = L(
  "Carne crudă: spală-ți mâinile, cuțitul și tocătorul cu apă caldă și săpun după ce o atingi, înainte să tai legume.",
  "Raw meat: wash your hands, knife and board with hot soapy water after touching it, before you cut any vegetables."
);

/** How many pan-loads a 28 cm pan can brown without crowding. */
export const batchesFor = (q: Quantity, perBatchGrams = 400): number =>
  q.unit === "g" && q.amount ? Math.max(1, Math.ceil(q.amount / perBatchGrams)) : 1;
