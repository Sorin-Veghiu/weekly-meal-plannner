import type { ActivityInput, ActivityWire } from "@shared/contract";
/**
 * Interfaces the application layer depends on (Dependency Inversion).
 * Kept small and separate (Interface Segregation): each service asks only for what it uses.
 */
import type { MealPlan } from "../domain/MealPlan";
import type { Week } from "../domain/Week";
import type { Preferences, SyncSettings } from "../domain/Preferences";
import type { RecipeVariant } from "../domain/RecipeVariant";
import type { UserRecipeDoc, UserRecipeSource } from "../domain/UserRecipe";
import type { ItemDoc, ItemDocSource } from "../domain/ItemDoc";

export type DocumentKind = "variant" | "plan" | "prefs" | "recipe" | "item" | "cook" | "proposal" | "fav" | "local";

/** The unit of storage and sync. `local` documents never leave the device. */
export interface StoredDocument {
  kind: DocumentKind;
  key: string;
  data: unknown;
  /** ms since epoch; last write wins during sync */
  updatedAt: number;
}

export interface PersistentDocumentStore {
  loadAll(): Promise<StoredDocument[]>;
  save(doc: StoredDocument): Promise<void>;
  saveMany(docs: StoredDocument[]): Promise<void>;
  clear(): Promise<void>;
}

export interface VariantReader { get(recipeId: string): RecipeVariant; }
export interface VariantWriter { save(variant: RecipeVariant): void; }
export type VariantRepository = VariantReader & VariantWriter;
/** Every recipe version that has been changed from the original. */
export interface VariantSource { all(): readonly RecipeVariant[]; }

export interface UserRecipeStore extends UserRecipeSource { save(doc: UserRecipeDoc): void; }
export interface ItemStore extends ItemDocSource { save(id: string, doc: ItemDoc): void; }

/** One document per calendar week. `legacy()` is the single undated plan saved before weeks existed. */
export interface PlanStore {
  find(week: Week): MealPlan | null;
  legacy(): MealPlan | null;
  save(week: Week, plan: MealPlan): void;
}
/** The plan of the week being looked at. */
export interface PlanReader { get(): MealPlan; }
export interface PreferencesStore { get(): Preferences; save(p: Preferences): void; }
export interface SyncSettingsStore { get(): SyncSettings; save(s: SyncSettings): void; }

export interface SyncResult { docs: StoredDocument[]; serverTime: number; activity?: ActivityWire[]; }

/** Who the server thinks you are. "unavailable" = this copy of the app has no server behind it (static hosting). */
export type Session = { kind: "signedIn"; email: string; scope?: string; shared?: boolean } | { kind: "signedOut" } | { kind: "unavailable" };

/** The server said the login is missing or expired. */
export class SignedOutError extends Error { constructor() { super("signed out"); } }
/** The server could not be reached (no internet, timeout). Not an error worth alarming anyone about. */
export class OfflineError extends Error { constructor() { super("offline"); } }

export interface SyncGateway {
  session(): Promise<Session>;
  exchange(docs: StoredDocument[], activity?: ActivityInput[]): Promise<SyncResult>;
}

/** What sync and backup need from local storage — nothing more. */
export interface DocumentSet {
  all(): StoredDocument[];
  merge(incoming: StoredDocument[]): Promise<number>;
  replaceAll(docs: StoredDocument[]): Promise<void>;
  onWrite(listener: (doc: StoredDocument, prev?: StoredDocument) => void): () => void;
}

/** Shared cooking progress ("cook" documents), keyed by recipe. */
export interface CookStore { read(key: string): unknown; write(key: string, value: unknown): void; keys(prefix: string): string[]; }

/** A few small values that belong to this device only (never synced). */
export interface LocalSlots { read(key: string): unknown; write(key: string, value: unknown): void; }

/** What sync needs from the activity history. */
export interface ActivityLog {
  /** changes made here that the server has not heard about yet */
  pending(): ActivityInput[];
  /** the server has them */
  sent(ids: string[]): void;
  /** the shared history, as the server has it */
  receive(feed: ActivityWire[]): void;
  clear(): void;
}

/** Looks a food up in an online nutrition database (through our own server). */
export interface NutritionHit { name: string; kcal100: number; }
export interface NutritionGateway { search(query: string): Promise<NutritionHit[]>; }

/** The server's side of notifications: which key to subscribe with, and which phones are registered. */
export interface PushGateway {
  publicKey(): Promise<string>;
  register(sub: { endpoint: string; p256dh: string; auth: string }): Promise<void>;
  unregister(endpoint: string): Promise<void>;
  /** Does the server hold a phone for this person? */
  enabled(): Promise<boolean>;
  /** Ask the server to send a test message to this person's phones; returns what each push service answered. */
  sendTest(): Promise<{ status: number; outcome: string }[]>;
}

/** What this phone/browser can do about notifications. */
export type PushSupport = "ok" | "needs-install" | "unsupported";
export interface BrowserPush {
  support(): PushSupport;
  permission(): "default" | "granted" | "denied";
  /** Asks the person (must be called from a tap). */
  requestPermission(): Promise<"default" | "granted" | "denied">;
  current(): Promise<{ endpoint: string } | null>;
  subscribe(publicKey: string): Promise<{ endpoint: string; p256dh: string; auth: string }>;
  unsubscribe(): Promise<string | null>;
}

/** The people you share plans, recipes and shopping with. */
export interface SpaceInfo {
  role: "none" | "owner" | "member";
  ownerEmail: string | null;
  members: string[];
  invites: string[];
  pending: { ownerEmail: string }[];
}
export interface SpaceGateway {
  get(): Promise<SpaceInfo>;
  invite(email: string): Promise<SpaceInfo>;
  uninvite(email: string): Promise<SpaceInfo>;
  join(ownerEmail: string): Promise<SpaceInfo>;
  leave(): Promise<SpaceInfo>;
  remove(email: string): Promise<SpaceInfo>;
}

export interface Clock { now(): number; }
export const systemClock: Clock = { now: () => Date.now() };
