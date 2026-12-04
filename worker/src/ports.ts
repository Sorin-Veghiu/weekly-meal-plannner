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
  upsertNewer(userId: string, docs: StoredDocument[]): Promise<number>;
}

/** Looks a food up in an online nutrition database. Throws ServiceError(502) if the database cannot be reached. */
export interface NutritionLookup { search(query: string): Promise<NutritionHit[]>; }

export class ServiceError extends Error {
  constructor(readonly status: 400 | 401 | 403 | 413 | 502 | 503, readonly code: string, message?: string) {
    super(message ?? code);
  }
}
