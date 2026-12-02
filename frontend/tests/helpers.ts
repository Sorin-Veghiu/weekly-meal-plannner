import { Catalog } from "../src/domain/Catalog";
import { CookingMethodRegistry } from "../src/domain/cooking/CookingMethodRegistry";
import { RecipeResolver } from "../src/domain/RecipeResolver";
import { StepRenderer } from "../src/domain/StepRenderer";
import { seedBundle } from "../src/infrastructure/seed/seedBundle";

export const catalog = new Catalog(seedBundle);
export const resolver = new RecipeResolver(catalog);
export const renderer = new StepRenderer(catalog, CookingMethodRegistry.withDefaults());

export class FakeClock {
  constructor(public t = 1_000) {}
  now = () => this.t;
  tick(ms = 1000) { this.t += ms; }
}
