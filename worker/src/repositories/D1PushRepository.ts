import type { PushRepository, PushSubscriptionRow } from "../ports";

export class D1PushRepository implements PushRepository {
  constructor(private readonly db: D1Database) {}

  async save(userId: string, sub: PushSubscriptionRow, now: number): Promise<void> {
    // the same phone signing in as someone else takes the address over
    await this.db.prepare(
      "INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at) VALUES (?1, ?2, ?3, ?4, ?5) " +
      "ON CONFLICT(endpoint) DO UPDATE SET user_id = ?2, p256dh = ?3, auth = ?4"
    ).bind(sub.endpoint, userId, sub.p256dh, sub.auth, now).run();
  }

  async remove(userId: string, endpoint: string): Promise<void> {
    await this.db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?1 AND user_id = ?2").bind(endpoint, userId).run();
  }

  async forget(endpoint: string): Promise<void> {
    await this.db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?1").bind(endpoint).run();
  }

  async forUser(userId: string): Promise<PushSubscriptionRow[]> {
    const { results } = await this.db.prepare("SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?1").bind(userId).all<PushSubscriptionRow>();
    return results;
  }

  async countForUser(userId: string): Promise<number> {
    const row = await this.db.prepare("SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?1").bind(userId).first<{ n: number }>();
    return Number(row?.n ?? 0);
  }

  async languageOf(userId: string): Promise<string | null> {
    const row = await this.db.prepare("SELECT data FROM documents WHERE user_id = ?1 AND kind = 'prefs' AND key = 'user'").bind(userId).first<{ data: string }>();
    try { return (JSON.parse(row?.data ?? "null") as { lang?: string } | null)?.lang ?? null; } catch { return null; }
  }

  async vapid(): Promise<{ publicKey: string; privateJwk: string } | null> {
    const row = await this.db.prepare("SELECT public_key, private_jwk FROM push_keys WHERE id = 1").first<{ public_key: string; private_jwk: string }>();
    return row ? { publicKey: row.public_key, privateJwk: row.private_jwk } : null;
  }

  async saveVapid(publicKey: string, privateJwk: string, now: number): Promise<void> {
    await this.db.prepare("INSERT OR IGNORE INTO push_keys (id, public_key, private_jwk, created_at) VALUES (1, ?1, ?2, ?3)").bind(publicKey, privateJwk, now).run();
  }

  async log(e: { at: number; userId: string; host: string; status: number; outcome: string; detail: string }): Promise<void> {
    await this.db.prepare("INSERT INTO push_log (at, user_id, host, status, outcome, detail) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
      .bind(e.at, e.userId, e.host, e.status, e.outcome, e.detail).run();
    await this.db.prepare("DELETE FROM push_log WHERE id <= (SELECT MAX(id) FROM push_log) - 100").run();
  }

  async tryThrottle(senderId: string, now: number, windowMs: number): Promise<boolean> {
    const r = await this.db.prepare(
      "INSERT INTO push_throttle (sender_id, last_at) VALUES (?1, ?2) " +
      "ON CONFLICT(sender_id) DO UPDATE SET last_at = ?2 WHERE push_throttle.last_at <= ?3"
    ).bind(senderId, now, now - windowMs).run();
    return (r.meta?.changes ?? 0) > 0;
  }
}
