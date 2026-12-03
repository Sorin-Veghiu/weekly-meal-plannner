/**
 * Interfaces the application layer depends on (Dependency Inversion).
 * Kept small and separate (Interface Segregation): each service asks only for what it uses.
 */
import type { MealPlan } from "../domain/MealPlan";
import type { Preferences, SyncSettings } from "../domain/Preferences";
import type { RecipeVariant } from "../domain/RecipeVariant";
import type { UserRecipeDoc, UserRecipeSource } from "../domain/UserRecipe";

export type DocumentKind = "variant" | "plan" | "prefs" | "recipe" | "local";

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

export interface UserRecipeStore extends UserRecipeSource { save(doc: UserRecipeDoc): void; }

export interface PlanStore { get(): MealPlan; save(plan: MealPlan): void; }
export interface PreferencesStore { get(): Preferences; save(p: Preferences): void; }
export interface SyncSettingsStore { get(): SyncSettings; save(s: SyncSettings): void; }

export interface SyncResult { docs: StoredDocument[]; serverTime: number; }

export interface SyncGateway {
  exchange(url: string, token: string, docs: StoredDocument[]): Promise<SyncResult>;
}

/** What sync and backup need from local storage — nothing more. */
export interface DocumentSet {
  all(): StoredDocument[];
  merge(incoming: StoredDocument[]): Promise<number>;
  replaceAll(docs: StoredDocument[]): Promise<void>;
  onWrite(listener: (doc: StoredDocument) => void): () => void;
}

export interface Clock { now(): number; }
export const systemClock: Clock = { now: () => Date.now() };
