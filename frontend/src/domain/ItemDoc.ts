import type { Aisle, ItemSeed } from "./SeedTypes";
import type { Localized } from "./Localized";

/** The parts of an ingredient a person may change. Everything else (cooking method, irritant…) stays as built. */
export interface ItemPatch {
  name?: Localized;
  aisle?: Aisle;
  shelf?: string;
  kcal100?: number;
  gramsPer?: ItemSeed["gramsPer"];
  aka?: string[];
}

/**
 * A person's change to one ingredient, stored as its own document (key = ingredient id) so that
 * edits to different ingredients never overwrite each other when two people share a space.
 * - an existing ingredient: `patch` is laid over the built-in values (empty patch = back to original)
 * - `created`: an ingredient added by the person; `item` is the whole thing
 * - `deleted`: soft delete (documents have no tombstones)
 */
export interface ItemDoc {
  patch?: ItemPatch;
  created?: ItemSeed;
  deleted?: boolean;
  /** this ingredient was merged into another: every recipe that used it now uses that one */
  mergedInto?: string;
}

/** What the Catalog needs from the stored changes. Must return the same Map instance until something changes. */
export interface ItemDocSource { all(): ReadonlyMap<string, ItemDoc>; }
