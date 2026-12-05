import type { PushKeyResponse, PushStatusResponse, PushTestResponse } from "@shared/contract";
import { OfflineError, SignedOutError, type PushGateway } from "../../application/ports";

export class HttpPushGateway implements PushGateway {
  constructor(private readonly fetchImpl: typeof fetch = (...a) => fetch(...a), private readonly timeoutMs = 10000) {}

  async publicKey(): Promise<string> { return ((await this.call("/api/push/key")) as PushKeyResponse).publicKey; }
  async enabled(): Promise<boolean> { return ((await this.call("/api/push")) as PushStatusResponse).enabled; }
  async sendTest() { return ((await this.call("/api/push/test", {})) as PushTestResponse).results; }
  async register(sub: { endpoint: string; p256dh: string; auth: string }): Promise<void> {
    await this.call("/api/push/subscribe", { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } });
  }
  async unregister(endpoint: string): Promise<void> { await this.call("/api/push/unsubscribe", { endpoint }); }

  private async call(path: string, body?: unknown): Promise<unknown> {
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
    } catch { throw new OfflineError(); } finally { clearTimeout(timer); }
    if (res.type === "opaqueredirect" || res.status === 401 || res.status === 403) throw new SignedOutError();
    if (!res.ok) throw new Error(`push_${res.status}`);
    return res.json();
  }
}
