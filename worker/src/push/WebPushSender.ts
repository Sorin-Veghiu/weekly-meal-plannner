import type { PushMessage, PushRepository, PushSender, PushSubscriptionRow } from "../ports";
import { generateVapidKeys, sendWebPush, type PushOutcome, type VapidKeys } from "./WebPush";

/**
 * Sends real notifications. The server's VAPID key pair is made the first time it is needed and kept in the
 * database (never in the code or the repository).
 */
export class WebPushSender implements PushSender {
  private keys: Promise<VapidKeys> | undefined;

  constructor(private readonly repo: PushRepository, private readonly subject: string, private readonly fetcher: typeof fetch = fetch) {}

  private load(): Promise<VapidKeys> {
    this.keys ??= (async () => {
      const found = await this.repo.vapid();
      if (found) return { publicKey: found.publicKey, privateJwk: JSON.parse(found.privateJwk) as JsonWebKey };
      const made = await generateVapidKeys();
      await this.repo.saveVapid(made.publicKey, JSON.stringify(made.privateJwk), Date.now());
      // if another request won the race, use its keys
      const stored = (await this.repo.vapid())!;
      return { publicKey: stored.publicKey, privateJwk: JSON.parse(stored.privateJwk) as JsonWebKey };
    })().catch((e) => { this.keys = undefined; throw e; });
    return this.keys;
  }

  async publicKey(): Promise<string> { return (await this.load()).publicKey; }

  async send(target: PushSubscriptionRow, message: PushMessage, nowMs: number): Promise<PushOutcome> {
    return sendWebPush(target, message, await this.load(), this.subject, nowMs, this.fetcher);
  }
}
