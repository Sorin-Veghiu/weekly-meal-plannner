import type { WireDocumentKind } from "../../../shared/contract";
import type { DocumentRepository, StoredDocument } from "../ports";

interface Row { kind: WireDocumentKind; key: string; data: string; updated_at: number; }

/** D1 allows a limited number of statements per batch; stay well under it. */
const CHUNK = 50;

export class D1DocumentRepository implements DocumentRepository {
  constructor(private readonly db: D1Database) {}

  async list(userId: string): Promise<StoredDocument[]> {
    const { results } = await this.db
      .prepare("SELECT kind, key, data, updated_at FROM documents WHERE user_id = ?1 ORDER BY updated_at, kind, key")
      .bind(userId).all<Row>();
    return results.map((r) => ({ kind: r.kind, key: r.key, data: JSON.parse(r.data) as Record<string, unknown>, updatedAt: r.updated_at }));
  }

  async keys(userId: string): Promise<Set<string>> {
    const { results } = await this.db.prepare("SELECT kind, key FROM documents WHERE user_id = ?1").bind(userId).all<{ kind: string; key: string }>();
    return new Set(results.map((r) => `${r.kind}/${r.key}`));
  }

  async upsertNewer(userId: string, docs: StoredDocument[]): Promise<number> {
    // Every statement is scoped by user_id taken from the verified identity, never from the request body.
    const stmt = this.db.prepare(
      `INSERT INTO documents (user_id, kind, key, data, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (user_id, kind, key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
       WHERE excluded.updated_at > documents.updated_at`
    );
    let written = 0;
    for (let i = 0; i < docs.length; i += CHUNK) {
      const results = await this.db.batch(
        docs.slice(i, i + CHUNK).map((d) => stmt.bind(userId, d.kind, d.key, JSON.stringify(d.data), d.updatedAt))
      );
      written += results.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
    }
    return written;
  }
}
