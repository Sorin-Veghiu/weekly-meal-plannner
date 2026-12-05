import type { NutritionHit, WireDocumentKind } from "../../shared/contract";

/** Interfaces the services depend on (Dependency Inversion). Concrete classes live in auth/ and repositories/. */
export interface Identity { email: string; }

export interface Authenticator {
  /** Who is calling, or null if the request carries no valid proof. Never throws for bad input. */
  authenticate(req: Request): Promise<Identity | null>;
}

export interface User { id: string; email: string; }

export interface UserRepository {
  /** Creates the user on first sign-in; returns the same user afterwards. */
  upsertByEmail(email: string, now: number): Promise<User>;
  /** Finds a person by email, ignoring case. */
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
}

/** Who shares data with whom. A space is identified by its owner's user id. */
export interface SpaceRepository {
  /** The owner of the space this person belongs to as a member, or null. */
  ownerOf(userId: string): Promise<string | null>;
  members(ownerId: string): Promise<User[]>;
  /** Lowercase emails invited by this owner. */
  invites(ownerId: string): Promise<string[]>;
  /** Open invitations addressed to this email. */
  invitesFor(email: string): Promise<User[]>;
  addInvite(ownerId: string, email: string, now: number): Promise<void>;
  removeInvite(ownerId: string, email: string): Promise<void>;
  /** Adds the member and consumes their invitation. */
  addMember(ownerId: string, userId: string, email: string, now: number): Promise<void>;
  removeMember(ownerId: string, userId: string): Promise<void>;
}

export interface StoredDocument {
  kind: WireDocumentKind;
  key: string;
  data: Record<string, unknown>;
  updatedAt: number;
}

export interface DocumentRepository {
  list(userId: string): Promise<StoredDocument[]>;
  /** "kind/key" of everything the user has, for quota checks. */
  keys(userId: string): Promise<Set<string>>;
  /** Writes each document only if it is newer than what is stored. Returns how many were written. */
  /** Stores what is newer; says how many were stored and of which kinds. */
  upsertNewer(userId: string, docs: StoredDocument[]): Promise<{ written: number; kinds: string[] }>;
}

export interface PushSubscriptionRow { endpoint: string; p256dh: string; auth: string; }

export interface PushRepository {
  save(userId: string, sub: PushSubscriptionRow, now: number): Promise<void>;
  /** Forgets one phone; only if it belongs to this person. */
  remove(userId: string, endpoint: string): Promise<void>;
  /** Forgets a dead address (the push service said it is gone). */
  forget(endpoint: string): Promise<void>;
  forUser(userId: string): Promise<PushSubscriptionRow[]>;
  countForUser(userId: string): Promise<number>;
  /** The language the person chose in the app, or null. */
  languageOf(userId: string): Promise<string | null>;
  vapid(): Promise<{ publicKey: string; privateJwk: string } | null>;
  /** Keeps the first key pair if two requests race. */
  saveVapid(publicKey: string, privateJwk: string, now: number): Promise<void>;
  /** True (and records it) when this sender has not caused a notification within `windowMs`. */
  /** Keeps the answer of each send, so a failure can be seen later (newest 100 are kept). */
  log(entry: { at: number; userId: string; host: string; status: number; outcome: string; detail: string }): Promise<void>;
  tryThrottle(senderId: string, now: number, windowMs: number): Promise<boolean>;
}

/** Sends one notification to one phone. */
export interface ActivityRow { id: string; at: number; ro: string; en: string; url: string; }
export interface ActivityRecord extends ActivityRow { actorId: string; actorEmail: string; }
export interface ActivityRepository {
  /** Stores what is new (an id already stored is ignored) and keeps only the newest `keep` for the space. */
  add(scope: string, actorId: string, rows: ActivityRow[], keep: number): Promise<void>;
  recent(scope: string, limit: number): Promise<ActivityRecord[]>;
}

export interface PushReport { outcome: "sent" | "gone" | "failed"; status: number; detail: string; }
export interface PushSender { send(target: PushSubscriptionRow, message: PushMessage, nowMs: number): Promise<PushReport>; }

export interface PushMessage { title: string; body: string; url: string; tag: string; }

/** Looks a food up in an online nutrition database. Throws ServiceError(502) if the database cannot be reached. */
export interface NutritionLookup { search(query: string): Promise<NutritionHit[]>; }

export class ServiceError extends Error {
  constructor(readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 502 | 503, readonly code: string, message?: string) {
    super(message ?? code);
  }
}
