import { LIMITS, SHARED_KINDS } from "../../../shared/contract";
import type { DocumentRepository, Identity, StoredDocument, User, UserRepository } from "../ports";
import { ServiceError } from "../ports";

export interface Clock { now(): number; }

/** A device with a wrong clock must not be able to plant a "newer than everything" document. */
const MAX_CLOCK_AHEAD_MS = 5 * 60 * 1000;

export class SyncService {
  constructor(
    private readonly users: UserRepository,
    private readonly docs: DocumentRepository,
    private readonly clock: Clock,
    /** whose documents hold this person's shared data (see SpaceService.scopeOf) */
    private readonly scopeOf: (user: User) => Promise<string> = async (u) => u.id
  ) {}

  /** Resolves (and on first sign-in creates) the user. */
  async userFor(identity: Identity): Promise<User> {
    return this.users.upsertByEmail(identity.email, this.clock.now());
  }

  /**
   * Plans, recipes and recipe edits live with the space owner when the person has joined a space; preferences always
   * stay with the person. Without a space, everything is the person's own.
   */
  private async scopes(user: User): Promise<{ shared: string; own: string; split: boolean }> {
    const shared = await this.scopeOf(user);
    return { shared, own: user.id, split: shared !== user.id };
  }

  private visible(d: StoredDocument, split: boolean, forShared: boolean): boolean {
    // while in someone else's space, the person's own older plans and recipes stay stored but out of sight
    return !split || (SHARED_KINDS.includes(d.kind) === forShared);
  }

  async scopeFor(user: User): Promise<string> { return this.scopeOf(user); }

  async list(user: User): Promise<StoredDocument[]> {
    const { shared, own, split } = await this.scopes(user);
    if (!split) return this.docs.list(own);
    return [...(await this.docs.list(own)).filter((d) => this.visible(d, true, false)), ...(await this.docs.list(shared)).filter((d) => this.visible(d, true, true))];
  }

  /** Store whatever is newer, then return everything the user can see so the device can catch up. */
  async sync(user: User, incoming: StoredDocument[]): Promise<{ accepted: number; documents: StoredDocument[]; shared?: { scope: string; kinds: string[] } }> {
    if (incoming.length > LIMITS.maxDocsPerRequest) throw new ServiceError(413, "too_many_documents");
    const { shared, own, split } = await this.scopes(user);
    const ceiling = this.clock.now() + MAX_CLOCK_AHEAD_MS;

    const targets: [string, StoredDocument[]][] = split
      ? [[shared, incoming.filter((d) => SHARED_KINDS.includes(d.kind))], [own, incoming.filter((d) => !SHARED_KINDS.includes(d.kind))]]
      : [[own, incoming]];

    let accepted = 0;
    const changedKinds = new Set<string>();
    for (const [scope, docs] of targets) {
      const existing = await this.docs.keys(scope);
      const fresh = new Set(docs.map((d) => `${d.kind}/${d.key}`).filter((k) => !existing.has(k)));
      if (existing.size + fresh.size > LIMITS.maxDocsPerUser) throw new ServiceError(413, "quota_exceeded");
    }
    for (const [scope, docs] of targets) {
      const r = await this.docs.upsertNewer(scope, docs.map((d) => ({ ...d, updatedAt: Math.min(d.updatedAt, ceiling) })));
      accepted += r.written;
      r.kinds.forEach((k) => changedKinds.add(k));
    }
    // only what was really stored counts: a phone re-sending everything it has must not look like a change
    const sharedKinds = [...changedKinds].filter((k) => (SHARED_KINDS as readonly string[]).includes(k));
    return { accepted, documents: await this.list(user), ...(accepted > 0 && sharedKinds.length ? { shared: { scope: shared, kinds: sharedKinds } } : {}) };
  }
}
