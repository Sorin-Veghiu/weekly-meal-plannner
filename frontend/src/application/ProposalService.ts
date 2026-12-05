import type { ChangeNotifier } from "./ChangeNotifier";
import type { Clock, CookStore, PlanStore } from "./ports";
import { MEALS, MealPlan, dayOf, mealOf, slotOf } from "../domain/MealPlan";
import { Week } from "../domain/Week";

export type ProposalStatus = "open" | "accepted" | "declined" | "withdrawn";

/** "How about this for Tuesday dinner?" — one per meal (a newer suggestion for the same meal replaces the older one). */
export interface ProposalDoc {
  week: string;
  slot: number;
  recipeId: string;
  servings: number;
  by: string;
  at: number;
  status: ProposalStatus;
  answeredBy?: string;
}

export interface Proposal extends ProposalDoc { key: string; mine: boolean; }
export interface MealChoice { week: Week; slot: number; date: Date; }

/** Breakfast until 10:00, lunch until 15:00, dinner until 21:00: the meal a suggestion is most likely about. */
const MEAL_ENDS_AT = [10, 15, 21];
const SHOW_ANSWERED_MS = 24 * 3600_000;

export const shortName = (email: string): string => email.split("@")[0] || "me";

/** Suggesting a meal to the other person, and answering their suggestions. */
export class ProposalService {
  constructor(
    private readonly store: CookStore,
    private readonly plans: PlanStore,
    private readonly notifier: ChangeNotifier,
    private readonly clock: Clock,
    private readonly email: () => string
  ) {}

  private me(): string { return shortName(this.email()); }

  /** The next `count` meals still ahead, starting with the one coming up. */
  nextMeals(count = 3): MealChoice[] {
    const now = new Date(this.clock.now());
    let day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let meal = MEAL_ENDS_AT.findIndex((h) => now.getHours() < h);
    if (meal < 0) { day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1); meal = 0; }
    const out: MealChoice[] = [];
    while (out.length < count) {
      out.push({ week: Week.of(day), slot: slotOf((day.getDay() + 6) % 7, meal), date: day });
      meal++;
      if (meal === MEALS.length) { meal = 0; day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1); }
    }
    return out;
  }

  propose(recipeId: string, week: Week, slot: number, servings: number): void {
    this.store.write(`${week.key}.${slot}`, { week: week.key, slot, recipeId, servings, by: this.me(), at: this.clock.now(), status: "open" } satisfies ProposalDoc);
    this.notifier.notify();
  }

  /** The day a proposal is about has passed: nothing to answer any more. */
  private over(p: ProposalDoc): boolean {
    const w = Week.parse(p.week);
    if (!w) return true;
    const d = w.day(dayOf(p.slot));
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() <= this.clock.now();
  }

  /** What to show: open suggestions, and answers to mine from the last day. Newest first. */
  list(): Proposal[] {
    const me = this.me(), now = this.clock.now();
    return this.store.keys("").flatMap((key) => {
      const d = this.store.read(key) as ProposalDoc | undefined;
      if (!d || this.over(d)) return [];
      const mine = d.by === me;
      const show = d.status === "open" || (mine && (d.status === "accepted" || d.status === "declined") && now - d.at < SHOW_ANSWERED_MS);
      return show ? [{ ...d, key, mine }] : [];
    }).sort((a, b) => b.at - a.at);
  }

  /** Suggestions from someone else still waiting for an answer from me. */
  waiting(): number { return this.list().filter((p) => !p.mine && p.status === "open").length; }

  /** Yes: the meal goes into the plan. */
  accept(key: string): void {
    const d = this.store.read(key) as ProposalDoc | undefined;
    const w = d && Week.parse(d.week);
    if (!d || !w || d.status !== "open") return;
    // the plan first, then the answer: the history then shows "accepted …" instead of a bare plan change
    this.plans.save(w, (this.plans.find(w) ?? MealPlan.empty()).assign(d.slot, d.recipeId, d.servings));
    this.answer(key, d, "accepted");
  }

  decline(key: string): void { this.answerIfOpen(key, "declined"); }
  withdraw(key: string): void { this.answerIfOpen(key, "withdrawn"); }

  private answerIfOpen(key: string, status: ProposalStatus): void {
    const d = this.store.read(key) as ProposalDoc | undefined;
    if (d?.status === "open") this.answer(key, d, status);
  }

  private answer(key: string, d: ProposalDoc, status: ProposalStatus): void {
    this.store.write(key, { ...d, status, answeredBy: this.me() } satisfies ProposalDoc);
    this.notifier.notify();
  }
}

export { mealOf, dayOf };
