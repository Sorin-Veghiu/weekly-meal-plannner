/**
 * The wire contract between the app and the sync API. Plain types only (no dependencies),
 * imported by both the frontend and the Worker so the two can never drift apart.
 */
export const DOCUMENT_KINDS = ["variant", "plan", "prefs", "recipe", "item", "cook", "proposal", "fav"] as const;
/** What a shared space holds. Everything else (preferences) stays with the person. */
export const SHARED_KINDS: readonly WireDocumentKind[] = ["variant", "plan", "recipe", "item", "cook", "proposal", "fav"];
/** Shared, but too small and frequent to announce on their own (cooking progress): no notification unless the app describes it. */
export const QUIET_KINDS: readonly WireDocumentKind[] = ["cook", "fav"];
export type WireDocumentKind = (typeof DOCUMENT_KINDS)[number];

export interface WireDocument {
  kind: WireDocumentKind;
  key: string;
  data: Record<string, unknown>;
  /** ms since epoch; last write wins */
  updated_at: number;
}

/** One thing a person changed in the shared space, described in both languages by the app that made the change. */
export interface ActivityInput {
  /** unique per change; the server ignores one it already has */
  id: string;
  /** ms since epoch */
  at: number;
  ro: string;
  en: string;
  /** where in the app the change can be seen, e.g. "/#/plan" */
  url: string;
}
/** An ActivityInput as the server hands it back. */
export interface ActivityWire extends ActivityInput {
  /** who made the change: the part of their address before the @ */
  by: string;
  mine: boolean;
}

export interface SyncRequest { documents: WireDocument[]; activity?: ActivityInput[]; }
export interface SyncResponse { documents: WireDocument[]; accepted: number; server_time: number; activity?: ActivityWire[]; }
export interface MeResponse {
  email: string;
  /** Whose plans, recipes and recipe edits this person sees: their own id, or the owner's when they joined a shared space. Opaque. */
  scope: string;
  /** true when `scope` is someone else's space, so this device must not adopt older local plans and recipes into it */
  shared: boolean;
}

/** A shared space between people who cook together. */
export interface SpaceResponse {
  /** "none": not in a space (you may still own invitations; see `invites`). */
  role: "none" | "owner" | "member";
  /** the person whose space this is (yourself when role is "owner") */
  ownerEmail: string | null;
  /** everyone in the space except the owner */
  members: string[];
  /** open invitations sent by you (owner only) */
  invites: string[];
  /** invitations addressed to you, from other people */
  pending: { ownerEmail: string }[];
}

/** One food from the nutrition database lookup. */
export interface NutritionHit { name: string; kcal100: number; }
export interface NutritionSearchResponse { results: NutritionHit[]; }

/** Server-enforced limits. The client stays under them; the server does not trust that. */
/** Notifications: whether this person has a phone registered, and the server's public key a phone needs to register. */
export interface PushStatusResponse { enabled: boolean; }
export interface PushKeyResponse { publicKey: string; }

export const LIMITS = {
  maxDocsPerRequest: 500,
  maxDocBytes: 256 * 1024,
  maxDocsPerUser: 5000,
  maxBodyBytes: 4 * 1024 * 1024,
  maxKeyLength: 64,
  maxActivityPerRequest: 30,
  maxActivityText: 160,
  activityKept: 200,
  activityShown: 60,
  maxSpaceMembers: 5,
  maxSpaceInvites: 10
} as const;

export interface PushTestResponse { results: { status: number; outcome: string }[]; }
