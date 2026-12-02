import type { Localized } from "./Localized";
import type { HeatLevel } from "./SeedTypes";

/** A step before language selection: what strategies and seed data produce. */
export interface StepDraft {
  title: Localized;
  text: Localized;
  tools?: string[];
  heat?: HeatLevel;
  ovenC?: number;
  timer?: number;
  done?: Localized;
  why?: Localized;
  safety?: Localized;
}

/** A step ready to show: one language, tokens filled in, user edits applied. */
export interface RenderedStep {
  key: string;
  title: string;
  text: string;
  tools: string[];
  heat?: HeatLevel;
  ovenC?: number;
  timerMin?: number;
  done?: string;
  why?: string;
  safety?: string;
  /** user replaced the text; original kept to allow "show original" */
  edited: boolean;
  originalText: string;
}

/** Electric hob 1–9 mapping, so "medium-high" is something a beginner can dial in. */
export const HEAT_SETTINGS: Record<HeatLevel, { hob: string; label: Localized }> = {
  low: { hob: "2–3", label: { ro: "foc mic", en: "low heat" } },
  "medium-low": { hob: "4", label: { ro: "foc mediu-mic", en: "medium-low heat" } },
  medium: { hob: "5", label: { ro: "foc mediu", en: "medium heat" } },
  "medium-high": { hob: "6–7", label: { ro: "foc mediu-mare", en: "medium-high heat" } },
  high: { hob: "8–9", label: { ro: "foc mare", en: "high heat" } }
};
