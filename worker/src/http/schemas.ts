import { z } from "zod";
import { DOCUMENT_KINDS, LIMITS, type SyncRequest } from "../../../shared/contract";

const encoder = new TextEncoder();

const documentSchema = z.object({
  kind: z.enum(DOCUMENT_KINDS),
  key: z.string().regex(/^[A-Za-z0-9._:-]+$/).max(LIMITS.maxKeyLength),
  data: z.record(z.string(), z.unknown()).refine((d) => encoder.encode(JSON.stringify(d)).length <= LIMITS.maxDocBytes, "document too large"),
  updated_at: z.number().int().nonnegative()
});

const activitySchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{8,40}$/),
  at: z.number().int().nonnegative(),
  ro: z.string().trim().min(1).max(LIMITS.maxActivityText),
  en: z.string().trim().min(1).max(LIMITS.maxActivityText),
  // only places inside the app: the text is shown to another person and a notification opens it
  url: z.string().regex(/^\/#\/[A-Za-z0-9_\-\/.%]{0,100}$/)
});

export const syncRequestSchema = z.object({
  documents: z.array(documentSchema).max(LIMITS.maxDocsPerRequest),
  activity: z.array(activitySchema).max(LIMITS.maxActivityPerRequest).optional()
}) satisfies z.ZodType<SyncRequest>;

/** What a person types into the "look up calories" box: a food name. */
export const nutritionQuerySchema = z.string().trim().min(2).max(60);

export const pushSubscribeSchema = z.object({
  endpoint: z.string().url().max(600),
  keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{16,32}$/) })
});
export const pushEndpointSchema = z.object({ endpoint: z.string().url().max(600) });

export const emailSchema = z.object({ email: z.string().trim().toLowerCase().email().max(120) });
export const ownerEmailSchema = z.object({ ownerEmail: z.string().trim().email().max(120) });
