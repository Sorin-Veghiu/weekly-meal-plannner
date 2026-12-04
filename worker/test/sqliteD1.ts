import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

/**
 * Just enough of Cloudflare's D1 API on top of Node's built-in SQLite (the same engine D1 runs),
 * so the repositories' real SQL — including the upsert's WHERE clause — is exercised in tests.
 */
// Loaded through require so the bundler leaves the built-in module alone; typed by hand (no @types for it yet).
type SQLInputValue = null | number | bigint | string | Uint8Array;
interface SqliteDb {
  exec(sql: string): void;
  prepare(sql: string): { run(...p: SQLInputValue[]): { changes: number | bigint }; all(...p: SQLInputValue[]): unknown[]; get(...p: SQLInputValue[]): unknown };
}
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: new (path: string) => SqliteDb };

class Statement {
  private params: SQLInputValue[] = [];
  constructor(private readonly db: SqliteDb, readonly sql: string) {}
  bind(...p: unknown[]): Statement { const s = new Statement(this.db, this.sql); s.params = p as SQLInputValue[]; return s; }
  async run() { const r = this.db.prepare(this.sql).run(...this.params); return { success: true, meta: { changes: Number(r.changes) } }; }
  async all<T>() { return { results: this.db.prepare(this.sql).all(...this.params) as T[] }; }
  async first<T>(): Promise<T | null> { return (this.db.prepare(this.sql).get(...this.params) as T | undefined) ?? null; }
}

export function createD1(): D1Database {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const dir = join(import.meta.dirname, "../migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) db.exec(readFileSync(join(dir, f), "utf8"));
  return {
    prepare: (sql: string) => new Statement(db, sql),
    batch: async (stmts: Statement[]) => Promise.all(stmts.map((s) => s.run()))
  } as unknown as D1Database;
}
