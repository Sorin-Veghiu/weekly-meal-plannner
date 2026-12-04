import { LIMITS } from "../../../shared/contract";
import type { DocumentRepository, Identity, StoredDocument, User, UserRepository } from "../ports";
import { ServiceError } from "../ports";

export interface Clock { now(): number; }

/** A device with a wrong clock must not be able to plant a "newer than everything" document. */
const MAX_CLOCK_AHEAD_MS = 5 * 60 * 1000;

export class SyncService {
  constructor(
    private readonly users: UserRepository,
    private readonly docs: DocumentRepository,
    private readonly clock: Clock
  ) {}

  /** Resolves (and on first sign-in creates) the user. */
  async userFor(identity: Identity): Promise<User> {
    return this.users.upsertByEmail(identity.email, this.clock.now());
  }

  async list(user: User): Promise<StoredDocument[]> {
    return this.docs.list(user.id);
  }

  /** Store whatever is newer, then return everything the user has so the device can catch up. */
  async sync(user: User, incoming: StoredDocument[]): Promise<{ accepted: number; documents: StoredDocument[] }> {
    if (incoming.length > LIMITS.maxDocsPerRequest) throw new ServiceError(413, "too_many_documents");

    const existing = await this.docs.keys(user.id);
    const fresh = new Set(incoming.map((d) => `${d.kind}/${d.key}`).filter((k) => !existing.has(k)));
    if (existing.size + fresh.size > LIMITS.maxDocsPerUser) throw new ServiceError(413, "quota_exceeded");

    const ceiling = this.clock.now() + MAX_CLOCK_AHEAD_MS;
    const clamped = incoming.map((d) => ({ ...d, updatedAt: Math.min(d.updatedAt, ceiling) }));
    const accepted = await this.docs.upsertNewer(user.id, clamped);
    return { accepted, documents: await this.docs.list(user.id) };
  }
}
