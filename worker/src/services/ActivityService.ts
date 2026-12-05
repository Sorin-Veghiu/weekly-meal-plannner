import { LIMITS, type ActivityInput, type ActivityWire } from "../../../shared/contract";
import type { ActivityRepository, User } from "../ports";

export const shortName = (email: string): string => email.split("@")[0] ?? email;

/** The history of changes in a shared space. */
export class ActivityService {
  constructor(private readonly repo: ActivityRepository, private readonly clock: { now(): number }) {}

  /** Keep what `user` says they changed. A time in the future is clamped, so a wrong clock cannot pin an entry on top. */
  async record(user: User, scope: string, entries: ActivityInput[]): Promise<void> {
    const now = this.clock.now();
    await this.repo.add(scope, user.id, entries.map((e) => ({ ...e, at: Math.min(e.at, now) })), LIMITS.activityKept);
  }

  async feed(user: User, scope: string): Promise<ActivityWire[]> {
    return (await this.repo.recent(scope, LIMITS.activityShown)).map((r) => ({
      id: r.id, at: r.at, ro: r.ro, en: r.en, url: r.url, by: shortName(r.actorEmail), mine: r.actorId === user.id
    }));
  }
}
