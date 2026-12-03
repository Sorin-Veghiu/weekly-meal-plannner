import type { ItemSeed, RecipeSeed } from "./SeedTypes";

/**
 * A recipe the user pasted in. It is stored as plain data (a normal RecipeSeed plus the
 * ingredients it introduced), so everything downstream — scaling, swapping, shopping list,
 * cook mode — treats it exactly like a built-in recipe.
 */
export interface UserRecipeDoc {
  recipe: RecipeSeed;
  /** ingredients the catalog did not know; ids start with "u-" */
  items: Record<string, ItemSeed>;
  /** soft delete: documents are synced last-write-wins and have no tombstones */
  deleted?: boolean;
}

/** What the Catalog needs from user recipes — a read-only list. */
export interface UserRecipeSource {
  /** Must return the same array instance until the content changes (the catalog memoizes on it). */
  all(): readonly UserRecipeDoc[];
}
