import items from "@seed/items.json";
import recipes from "@seed/recipes.json";
import glossary from "@seed/glossary.json";
import tools from "@seed/tools.json";
import sideDishes from "@seed/side-dishes.json";
import dietary from "@seed/dietary.json";
import type { SeedBundle } from "../../domain/SeedTypes";

/** Recipe content is bundled into the app, so it is available offline from the first launch. */
export const seedBundle: SeedBundle = { items, recipes, glossary, tools, sideDishes, dietary } as unknown as SeedBundle;
