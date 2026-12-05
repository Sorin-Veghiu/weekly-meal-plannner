import type { ActivityRecord, ActivityRepository, ActivityRow } from "../ports";

export class D1ActivityRepository implements ActivityRepository {
  constructor(private readonly db: D1Database) {}

  async add(scope: string, actorId: string, rows: ActivityRow[], keep: number): Promise<void> {
    if (!rows.length) return;
    await this.db.batch(rows.map((r) =>
      this.db.prepare("INSERT OR IGNORE INTO activity (id, scope, actor_id, at, ro, en, url) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
        .bind(r.id, scope, actorId, r.at, r.ro, r.en, r.url)));
    await this.db.prepare(
      "DELETE FROM activity WHERE scope = ?1 AND id NOT IN (SELECT id FROM activity WHERE scope = ?1 ORDER BY at DESC, rowid DESC LIMIT ?2)"
    ).bind(scope, keep).run();
  }

  async recent(scope: string, limit: number): Promise<ActivityRecord[]> {
    const { results } = await this.db.prepare(
      "SELECT a.id, a.at, a.ro, a.en, a.url, a.actor_id, u.email FROM activity a JOIN users u ON u.id = a.actor_id " +
      "WHERE a.scope = ?1 ORDER BY a.at DESC, a.rowid DESC LIMIT ?2"
    ).bind(scope, limit).all<{ id: string; at: number; ro: string; en: string; url: string; actor_id: string; email: string }>();
    return results.map((r) => ({ id: r.id, at: r.at, ro: r.ro, en: r.en, url: r.url, actorId: r.actor_id, actorEmail: r.email }));
  }
}
