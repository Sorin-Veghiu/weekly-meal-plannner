/**
 * The wire contract between the app and the sync API. Plain types only (no dependencies),
 * imported by both the frontend and the Worker so the two can never drift apart.
 */
export const DOCUMENT_KINDS = ["variant", "plan", "prefs", "recipe"] as const;
export type WireDocumentKind = (typeof DOCUMENT_KINDS)[number];

export interface WireDocument {
  kind: WireDocumentKind;
  key: string;
  data: Record<string, unknown>;
  /** ms since epoch; last write wins */
  updated_at: number;
}

export interface SyncRequest { documents: WireDocument[]; }
export interface SyncResponse { documents: WireDocument[]; accepted: number; server_time: number; }
export interface MeResponse { email: string; }

/** One food from the nutrition database lookup. */
export interface NutritionHit { name: string; kcal100: number; }
export interface NutritionSearchResponse { results: NutritionHit[]; }

/** Server-enforced limits. The client stays under them; the server does not trust that. */
export const LIMITS = {
  maxDocsPerRequest: 500,
  maxDocBytes: 256 * 1024,
  maxDocsPerUser: 5000,
  maxBodyBytes: 4 * 1024 * 1024,
  maxKeyLength: 64
} as const;
