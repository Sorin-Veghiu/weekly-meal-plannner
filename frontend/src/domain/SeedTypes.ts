/**
 * Shapes of the JSON files in shared/seed. These are the raw data contract;
 * domain classes wrap them with behaviour.
 */
import type { Localized } from "./Localized";
import type { Unit } from "./Quantity";

export type IrritantTag = "tomato" | "citrus" | "onion" | "garlic" | "mustard" | "vinegar" | "chili" | "fat";
export type Aisle = "meat" | "deli" | "produce" | "pantry" | "bakery" | "dairy" | "frozen" | "none";
export type ProteinCategory = "chicken" | "beef" | "pork";
export type HeatLevel = "low" | "medium-low" | "medium" | "medium-high" | "high";

export interface ItemSeed {
  name: Localized;
  aisle: Aisle;
  shelf: string;
  irritant?: IrritantTag;
  /** how a beginner prepares this item raw (wash, peel, cut) */
  prep?: Localized;
  protein?: { method: string; minutes: number; category: ProteinCategory };
  side?: { method: string; amount: number; unit: Unit; minutes: number };
  /** kcal per 100 g (raw or dry, as bought). Absent = unknown, and the recipe's calories are then shown as incomplete. */
  kcal100?: number;
  /** grams in one measure of a unit: { pc: 55 } for an egg, { tsp: 2 } for cumin, { ml: 0.92 } for oil */
  gramsPer?: Partial<Record<Unit, number>>;
  /** other names people use for it (from ingredients merged into this one); searching and pasting recognise them */
  aka?: string[];
}

export interface OptionSeed {
  item?: string;
  omit?: boolean;
  amount?: number | null;
  unit?: Unit | null;
}

export interface IngredientSeed {
  slot: string;
  item?: string;
  omit?: boolean;
  amount?: number | null;
  unit?: Unit | null;
  alts?: OptionSeed[];
}

export interface StepSeed {
  title: Localized;
  text: Localized;
  tools?: string[];
  heat?: HeatLevel;
  ovenC?: number;
  timer?: number;
  done?: Localized;
  why?: Localized;
  safety?: Localized;
  requires?: string;
}

export type StepEntrySeed = StepSeed | "@protein" | "@side";

export interface RecipeSeed {
  id: string;
  source: "I" | "T" | "X";
  minutes: number;
  kcalPerServing: number;
  baseServings: number;
  favourite: boolean;
  title: Localized;
  tags?: string[];
  protein?: { amount: number; unit: Unit; options: string[]; seasoning: Localized };
  side?: { options: string[]; herb: Localized };
  ingredients: IngredientSeed[];
  steps: StepEntrySeed[];
  suggestedSides: string[];
}

export interface GlossarySeed {
  id: string;
  term: Localized;
  match: { ro: string[]; en: string[] };
  def: Localized;
}

export interface SideDishSeed {
  name: Localized;
  minutes: number;
  how: Localized;
}

export interface DietarySeed {
  intro: Localized;
  tags: Record<IrritantTag, Localized>;
  general: Localized[];
}

export interface SeedBundle {
  items: Record<string, ItemSeed>;
  recipes: RecipeSeed[];
  glossary: GlossarySeed[];
  tools: Record<string, Localized>;
  sideDishes: Record<string, SideDishSeed>;
  dietary: DietarySeed;
}
