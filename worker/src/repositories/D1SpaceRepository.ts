import type { SpaceRepository, User } from "../ports";

export class D1SpaceRepository implements SpaceRepository {
  constructor(private readonly db: D1Database) {}

  async ownerOf(userId: string): Promise<string | null> {
    const row = await this.db.prepare("SELECT owner_id FROM space_members WHERE user_id = ?1").bind(userId).first<{ owner_id: string }>();
    return row?.owner_id ?? null;
  }

  async members(ownerId: string): Promise<User[]> {
    const { results } = await this.db
      .prepare("SELECT u.id, u.email FROM space_members m JOIN users u ON u.id = m.user_id WHERE m.owner_id = ?1 ORDER BY m.joined_at")
      .bind(ownerId).all<User>();
    return results;
  }

  async invites(ownerId: string): Promise<string[]> {
    const { results } = await this.db.prepare("SELECT email FROM space_invites WHERE owner_id = ?1 ORDER BY created_at").bind(ownerId).all<{ email: string }>();
    return results.map((r) => r.email);
  }

  async invitesFor(email: string): Promise<User[]> {
    const { results } = await this.db
      .prepare("SELECT u.id, u.email FROM space_invites i JOIN users u ON u.id = i.owner_id WHERE i.email = lower(?1) ORDER BY i.created_at")
      .bind(email).all<User>();
    return results;
  }

  async addInvite(ownerId: string, email: string, now: number): Promise<void> {
    await this.db.prepare("INSERT OR IGNORE INTO space_invites (owner_id, email, created_at) VALUES (?1, lower(?2), ?3)").bind(ownerId, email, now).run();
  }

  async removeInvite(ownerId: string, email: string): Promise<void> {
    await this.db.prepare("DELETE FROM space_invites WHERE owner_id = ?1 AND email = lower(?2)").bind(ownerId, email).run();
  }

  async addMember(ownerId: string, userId: string, email: string, now: number): Promise<void> {
    await this.db.batch([
      this.db.prepare("INSERT INTO space_members (owner_id, user_id, joined_at) VALUES (?1, ?2, ?3)").bind(ownerId, userId, now),
      this.db.prepare("DELETE FROM space_invites WHERE owner_id = ?1 AND email = lower(?2)").bind(ownerId, email)
    ]);
  }

  async removeMember(ownerId: string, userId: string): Promise<void> {
    await this.db.prepare("DELETE FROM space_members WHERE owner_id = ?1 AND user_id = ?2").bind(ownerId, userId).run();
  }
}
