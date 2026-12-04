import type { User, UserRepository } from "../ports";

export class D1UserRepository implements UserRepository {
  constructor(private readonly db: D1Database) {}

  async upsertByEmail(email: string, now: number): Promise<User> {
    // INSERT OR IGNORE keeps the first id; then read back whichever row won.
    await this.db.prepare("INSERT OR IGNORE INTO users (id, email, created_at) VALUES (?1, ?2, ?3)")
      .bind(crypto.randomUUID(), email, now).run();
    const row = await this.db.prepare("SELECT id, email FROM users WHERE email = ?1").bind(email).first<User>();
    if (!row) throw new Error("user row missing after upsert");
    return row;
  }

  findByEmail(email: string): Promise<User | null> {
    return this.db.prepare("SELECT id, email FROM users WHERE lower(email) = lower(?1)").bind(email).first<User>();
  }

  findById(id: string): Promise<User | null> {
    return this.db.prepare("SELECT id, email FROM users WHERE id = ?1").bind(id).first<User>();
  }
}
