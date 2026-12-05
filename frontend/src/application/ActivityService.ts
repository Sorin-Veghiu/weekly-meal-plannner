import type { ActivityInput, ActivityWire } from "@shared/contract";
import { SHARED_KINDS } from "@shared/contract";
import type { ChangeNotifier } from "./ChangeNotifier";
import { tickText, type ChangeDescriber, type Described } from "./ChangeDescriber";
import type { ActivityLog, Clock, DocumentSet, LocalSlots } from "./ports";

interface Pending extends ActivityInput { topic: string; ticks?: number; }
interface Feed { entries: ActivityWire[]; /** newest entry the person has looked at; null = never received a feed */ seenAt: number | null; }

const OUTBOX = "activity-out";
const FEED = "activity-feed";
const MAX_PENDING = 30;

/**
 * What changed in the shared space: records what this person changes (to be told to the other person with the next
 * sync) and keeps the shared history for the Activity screen, with a count of what the person has not seen yet.
 */
export class ActivityService implements ActivityLog {
  constructor(
    docs: DocumentSet,
    private readonly describer: ChangeDescriber,
    private readonly slots: LocalSlots,
    private readonly notifier: ChangeNotifier,
    private readonly clock: Clock,
    private readonly newId: () => string = () => crypto.randomUUID().replace(/-/g, "").slice(0, 20)
  ) {
    docs.onWrite((doc, prev) => {
      if ((SHARED_KINDS as readonly string[]).includes(doc.kind)) this.record(this.describer.describe(doc, prev));
    });
  }

  private outbox(): Pending[] { return (this.slots.read(OUTBOX) as Pending[] | undefined) ?? []; }

  private record(changes: Described[]): void {
    if (!changes.length) return;
    let out = this.outbox();
    for (const c of changes) {
      const old = out.find((p) => p.topic === c.topic);
      out = out.filter((p) => p.topic !== c.topic);
      if (c.ticks !== undefined) {
        const net = (old?.ticks ?? 0) + c.ticks;
        if (net === 0) continue; // ticked and unticked again: nothing happened
        out.push({ id: this.newId(), at: this.clock.now(), topic: c.topic, url: c.url, ticks: net, ...tickText(net) });
      } else out.push({ id: this.newId(), at: this.clock.now(), topic: c.topic, url: c.url, ro: c.ro, en: c.en });
    }
    this.slots.write(OUTBOX, out.slice(-MAX_PENDING));
  }

  pending(): ActivityInput[] { return this.outbox().map(({ id, at, ro, en, url }) => ({ id, at, ro, en, url })); }

  sent(ids: string[]): void {
    if (!ids.length) return;
    const gone = new Set(ids);
    this.slots.write(OUTBOX, this.outbox().filter((p) => !gone.has(p.id)));
  }

  private feed(): Feed { return (this.slots.read(FEED) as Feed | undefined) ?? { entries: [], seenAt: null }; }
  private newest(entries: ActivityWire[]): number { return entries.reduce((m, e) => Math.max(m, e.at), 0); }

  receive(entries: ActivityWire[]): void {
    const f = this.feed();
    // the first time, what is already there is history, not news
    this.slots.write(FEED, { entries, seenAt: f.seenAt ?? this.newest(entries) } satisfies Feed);
    this.notifier.notify();
  }

  entries(): readonly ActivityWire[] { return this.feed().entries; }
  /** Other people's changes the person has not looked at yet. */
  unread(): number { const f = this.feed(); return f.entries.filter((e) => !e.mine && e.at > (f.seenAt ?? Infinity)).length; }
  seenAt(): number { return this.feed().seenAt ?? Infinity; }

  markSeen(): void {
    const f = this.feed();
    const newest = this.newest(f.entries);
    if (newest <= (f.seenAt ?? -1)) return;
    this.slots.write(FEED, { ...f, seenAt: newest } satisfies Feed);
    this.notifier.notify();
  }

  clear(): void {
    this.slots.write(OUTBOX, []);
    this.slots.write(FEED, { entries: [], seenAt: null } satisfies Feed);
    this.notifier.notify();
  }
}
