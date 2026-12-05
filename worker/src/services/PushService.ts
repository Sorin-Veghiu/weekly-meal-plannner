import type { PushMessage, PushRepository, PushSender, SpaceRepository, User, UserRepository } from "../ports";
import { ServiceError } from "../ports";

export interface Clock { now(): number; }

/** Only the real push services may be called: a person-supplied address must never make this server fetch an arbitrary URL. */
const PUSH_HOSTS = [/(^|\.)push\.apple\.com$/, /^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];

export function isPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch { return false; }
}

const TEXT = {
  ro: { title: "Planificator de mese", plan: "planul de mese", recipes: "rețetele", both: "planul și rețetele", did: (who: string, what: string) => `${who} a modificat ${what}.` },
  en: { title: "Weekly Meal Planner", plan: "the meal plan", recipes: "the recipes", both: "the plan and the recipes", did: (who: string, what: string) => `${who} changed ${what}.` }
} as const;

export interface SharedChange { scope: string; kinds: string[]; }

/** Who gets told about what, and when. */
export class PushService {
  constructor(
    private readonly users: UserRepository,
    private readonly spaces: SpaceRepository,
    private readonly repo: PushRepository,
    private readonly sender: PushSender & { publicKey(): Promise<string> },
    private readonly clock: Clock,
    /** one message per burst of edits, not one per edit */
    private readonly windowMs = 10 * 60_000
  ) {}

  publicKey(): Promise<string> { return this.sender.publicKey(); }

  async enabled(user: User): Promise<boolean> { return (await this.repo.countForUser(user.id)) > 0; }

  async subscribe(user: User, sub: { endpoint: string; p256dh: string; auth: string }): Promise<void> {
    if (!isPushEndpoint(sub.endpoint)) throw new ServiceError(400, "invalid_push_endpoint");
    await this.repo.save(user.id, sub, this.clock.now());
  }

  async unsubscribe(user: User, endpoint: string): Promise<void> {
    await this.repo.remove(user.id, endpoint);
  }

  /** Tell the other people in the space that `sender` changed something. Never throws: a failed notification must not fail a save. */
  async notifySpaceChange(sender: User, change: SharedChange): Promise<void> {
    try {
      const owner = await this.users.findById(change.scope);
      const members = await this.spaces.members(change.scope);
      const others = [...(owner ? [owner] : []), ...members].filter((u) => u.id !== sender.id);
      if (!others.length) return;
      if (!(await this.repo.tryThrottle(sender.id, this.clock.now(), this.windowMs))) return;

      const plan = change.kinds.includes("plan");
      const recipes = change.kinds.some((k) => k !== "plan");
      const who = sender.email.split("@")[0];
      for (const person of others) {
        const subs = await this.repo.forUser(person.id);
        if (!subs.length) continue;
        const lang = (await this.repo.languageOf(person.id)) === "en" ? "en" : "ro";
        const t = TEXT[lang];
        const message: PushMessage = {
          title: t.title,
          body: t.did(who, plan && recipes ? t.both : plan ? t.plan : t.recipes),
          url: plan ? "/#/plan" : "/#/",
          tag: "space-change"
        };
        for (const s of subs) {
          const outcome = await this.sender.send(s, message, this.clock.now());
          if (outcome === "gone") await this.repo.forget(s.endpoint);
        }
      }
    } catch (e) {
      console.error("push failed", e);
    }
  }
}
