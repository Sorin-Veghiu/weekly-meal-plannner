import type { SpaceResponse } from "@shared/contract";
import { OfflineError, SignedOutError, type SpaceGateway, type SpaceInfo } from "../../application/ports";

/** Thrown with the server's reason, for example "no_invitation" or "space_full". */
export class SpaceError extends Error { constructor(readonly code: string, readonly status: number) { super(code); } }

export class HttpSpaceGateway implements SpaceGateway {
  constructor(private readonly fetchImpl: typeof fetch = (...a) => fetch(...a), private readonly timeoutMs = 10000) {}

  get(): Promise<SpaceInfo> { return this.call("/api/space"); }
  invite(email: string): Promise<SpaceInfo> { return this.call("/api/space/invite", { email }); }
  uninvite(email: string): Promise<SpaceInfo> { return this.call("/api/space/uninvite", { email }); }
  join(ownerEmail: string): Promise<SpaceInfo> { return this.call("/api/space/join", { ownerEmail }); }
  leave(): Promise<SpaceInfo> { return this.call("/api/space/leave", {}); }
  remove(email: string): Promise<SpaceInfo> { return this.call("/api/space/remove", { email }); }

  private async call(path: string, body?: unknown): Promise<SpaceInfo> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await this.fetchImpl(path, {
        method: body === undefined ? "GET" : "POST",
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "manual", credentials: "same-origin", signal: ctrl.signal
      });
    } catch {
      throw new OfflineError();
    } finally {
      clearTimeout(timer);
    }
    if (res.type === "opaqueredirect" || res.status === 401) throw new SignedOutError();
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { error?: string } | null;
      if (err?.error) throw new SpaceError(err.error, res.status); // our server explaining a refusal
      if (res.status === 403) throw new SignedOutError();          // the login page in front of it saying no
      throw new SpaceError("error", res.status);
    }
    const json = (await res.json().catch(() => null)) as Partial<SpaceResponse> | null;
    if (!json || !Array.isArray(json.members)) throw new SpaceError("bad_response", res.status);
    return json as SpaceInfo;
  }
}
