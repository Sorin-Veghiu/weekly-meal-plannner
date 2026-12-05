import { QUIET_KINDS, type ActivityInput } from "../../../shared/contract";
import type { PushMessage, PushReport, PushSubscriptionRow, PushRepository, PushSender, SpaceRepository, User, UserRepository } from "../ports";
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

export interface SharedChange { scope: string; kinds: string[]; /** what the sender says they changed (may be empty for older apps) */ entries?: ActivityInput[]; }

/** "Ana: Marți, cină: Pui la tigaie" — what changed, in the reader's language, and where to look. */
export function describe(who: string, entries: ActivityInput[], lang: "ro" | "en", title: string): PushMessage {
  const text = (e: ActivityInput) => e[lang];
  const first = entries[0]!;
  let body = `${who}: ${text(first)}`;
  if (entries.length > 1) body += entries.length === 2 ? ` · ${text(entries[1]!)}` : ` (+${entries.length - 1})`;
  if (body.length > 170) body = body.slice(0, 167) + "…";
  return { title, body, url: entries.length === 1 ? first.url : "/#/activity", tag: first.id };
}

/** Who gets told about what, and when. */
export class PushService {
  constructor(
    private readonly users: UserRepository,
    private readonly spaces: SpaceRepository,
    private readonly repo: PushRepository,
    private readonly sender: PushSender & { publicKey(): Promise<string> },
    private readonly clock: Clock,
    /** edits seconds apart are one message (the app saves 2 s after each edit); anything later is a new message */
    private readonly windowMs = 15_000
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

  private async deliver(userId: string, sub: PushSubscriptionRow, message: PushMessage): Promise<PushReport> {
    const now = this.clock.now();
    const report = await this.sender.send(sub, message, now);
    if (report.outcome === "gone") await this.repo.forget(sub.endpoint);
    if (report.outcome !== "sent") console.error("push not delivered", report.status, report.detail);
    await this.repo.log({ at: now, userId, host: new URL(sub.endpoint).hostname, ...report }).catch(() => undefined);
    return report;
  }

  /** Send a test message to this person's own phones and say what each push service answered. */
  async sendTest(user: User): Promise<{ status: number; outcome: string }[]> {
    const lang = (await this.repo.languageOf(user.id)) === "en" ? "en" : "ro";
    const message: PushMessage = {
      title: TEXT[lang].title, url: "/#/", tag: "test",
      body: lang === "en" ? "Test: notifications work on this phone." : "Test: notificările funcționează pe acest telefon."
    };
    const subs = await this.repo.forUser(user.id);
    return Promise.all(subs.map(async (s) => { const r = await this.deliver(user.id, s, message); return { status: r.status, outcome: r.outcome }; }));
  }

  /** Tell the other people in the space that `sender` changed something. Never throws: a failed notification must not fail a save. */
  async notifySpaceChange(sender: User, change: SharedChange): Promise<void> {
    try {
      // ticking a cooking step is not worth a notification; starting to cook together is (the app describes that)
      if (!change.entries?.length && change.kinds.every((k) => (QUIET_KINDS as readonly string[]).includes(k))) return;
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
        const entries = change.entries ?? [];
        const message: PushMessage = entries.length
          ? describe(who, entries, lang, t.title)
          : { title: t.title, body: t.did(who, plan && recipes ? t.both : plan ? t.plan : t.recipes), url: plan ? "/#/plan" : "/#/", tag: "space-change" };
        await Promise.all(subs.map((s) => this.deliver(person.id, s, message)));
      }
    } catch (e) {
      console.error("push failed", e);
    }
  }
}
