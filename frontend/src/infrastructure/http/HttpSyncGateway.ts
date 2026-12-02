import type { StoredDocument, SyncGateway, SyncResult } from "../../application/ports";
import type { components } from "./api-types";

type SyncRequest = components["schemas"]["SyncRequest"];
type SyncResponse = components["schemas"]["SyncResponse"];

/** Talks to the optional FastAPI backend. DTO types are generated from its OpenAPI schema. */
export class HttpSyncGateway implements SyncGateway {
  constructor(private readonly fetchImpl: typeof fetch = (...a) => fetch(...a), private readonly timeoutMs = 10000) {}

  async exchange(url: string, token: string, docs: StoredDocument[]): Promise<SyncResult> {
    const body: SyncRequest = {
      documents: docs.map((d) => ({ kind: d.kind as "variant" | "plan" | "prefs", key: d.key, data: d.data as Record<string, unknown>, updated_at: d.updatedAt }))
    };
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(`${url.replace(/\/+$/, "")}/api/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
        signal: ctrl.signal
      });
      if (res.status === 401) throw new Error("unauthorized");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as SyncResponse;
      return {
        serverTime: json.server_time,
        docs: json.documents.map((d) => ({ kind: d.kind, key: d.key, data: d.data, updatedAt: d.updated_at }))
      };
    } finally {
      clearTimeout(t);
    }
  }
}
