import type { CookingMethodStrategy } from "./CookingMethodStrategy";
import { ChopPanFry, MedallionPanFry, MinceBrown, ReadyMeatDice, SteakSear, StripPanFry } from "./ProteinStrategies";
import { AbsorptionRice, BoilPotatoes, CouscousSoak, OvenRoast, ToastBread } from "./SideStrategies";

/** Looks up a strategy by the `method` name stored in items.json. */
export class CookingMethodRegistry {
  private readonly byMethod = new Map<string, CookingMethodStrategy>();

  register(strategy: CookingMethodStrategy): this {
    this.byMethod.set(strategy.method, strategy);
    return this;
  }

  get(method: string): CookingMethodStrategy {
    const s = this.byMethod.get(method);
    if (!s) throw new Error(`No cooking strategy registered for "${method}"`);
    return s;
  }

  has(method: string): boolean {
    return this.byMethod.has(method);
  }

  static withDefaults(): CookingMethodRegistry {
    return new CookingMethodRegistry()
      .register(new StripPanFry()).register(new SteakSear()).register(new MedallionPanFry())
      .register(new MinceBrown()).register(new ChopPanFry()).register(new ReadyMeatDice())
      .register(new OvenRoast()).register(new AbsorptionRice()).register(new BoilPotatoes())
      .register(new ToastBread()).register(new CouscousSoak());
  }
}
