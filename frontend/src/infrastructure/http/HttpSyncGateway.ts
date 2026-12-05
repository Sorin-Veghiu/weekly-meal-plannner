import type { ActivityInput, MeResponse, SyncRequest, SyncResponse, WireDocumentKind } from "@shared/contract";
import { OfflineError, SignedOutError, type Session, type StoredDocument, type SyncGateway, type SyncResult } from "../../application/ports";

/**
 * Talks to the API on the same address the app was loaded from. The browser carries the login cookie
 * itself; the app never sees a password or token. The wire types live in shared/contract.ts.
 */
export class HttpSyncGateway implements SyncGateway {
  constructor(private readonly fetchImpl: typeof fetch = (...a) => fetch(...a), private readonly timeoutMs = 10000) {}

  async session(): Promise<Session> {
    const res = await this.request("/api/me");
    if (this.isSignedOut(res)) return { kind: "signedOut" };
    if (res.status === 404 || res.status === 405) return { kind: "unavailable" };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    // a static host may answer every path with the app's own page: that is not a server either
    const body = (await res.json().catch(() => null)) as Partial<MeResponse> | null;
    return typeof body?.email === "string"
      ? { kind: "signedIn", email: body.email, scope: typeof body.scope === "string" ? body.scope : undefined, shared: body.shared === true }
      : { kind: "unavailable" };
  }

  async exchange(docs: StoredDocument[], activity: ActivityInput[] = []): Promise<SyncResult> {
    const body: SyncRequest = {
      documents: docs.map((d) => ({ kind: d.kind as WireDocumentKind, key: d.key, data: d.data as Record<string, unknown>, updated_at: d.updatedAt })),
      ...(activity.length ? { activity } : {})
    };
    const res = await this.request("/api/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (this.isSignedOut(res)) throw new SignedOutError();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as SyncResponse;
    return { serverTime: json.server_time, activity: json.activity, docs: json.documents.map((d) => ({ kind: d.kind, key: d.key, data: d.data, updatedAt: d.updated_at })) };
  }

  /** Access answers an expired login with a redirect to its own login page; `manual` lets us see that instead of following it. */
  private isSignedOut(res: Response): boolean {
    return res.type === "opaqueredirect" || res.status === 401 || res.status === 403;
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(path, { ...init, redirect: "manual", credentials: "same-origin", signal: ctrl.signal });
    } catch {
      throw new OfflineError();
    } finally {
      clearTimeout(t);
    }
  }
}
