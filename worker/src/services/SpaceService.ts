import { LIMITS, type SpaceResponse } from "../../../shared/contract";
import type { SpaceRepository, User, UserRepository } from "../ports";
import { ServiceError } from "../ports";

export interface Clock { now(): number; }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Who shares with whom. Rules, in one place:
 *  - a person is in at most one space as a member;
 *  - someone who has members of their own cannot join another space (they would be cutting off the people they invited);
 *  - only invited email addresses can join, and only the owner can invite or remove.
 */
export class SpaceService {
  constructor(private readonly users: UserRepository, private readonly spaces: SpaceRepository, private readonly clock: Clock) {}

  /** The user id whose documents hold this person's shared data: the space owner's, or their own. */
  async scopeOf(user: User): Promise<string> {
    return (await this.spaces.ownerOf(user.id)) ?? user.id;
  }

  async describe(user: User): Promise<SpaceResponse> {
    const ownerId = await this.spaces.ownerOf(user.id);
    const pending = (await this.spaces.invitesFor(user.email)).map((o) => ({ ownerEmail: o.email }));
    if (ownerId) {
      const owner = await this.users.findById(ownerId);
      const members = await this.spaces.members(ownerId);
      return { role: "member", ownerEmail: owner?.email ?? null, members: members.map((m) => m.email), invites: [], pending: [] };
    }
    const members = await this.spaces.members(user.id);
    const invites = await this.spaces.invites(user.id);
    return { role: members.length ? "owner" : "none", ownerEmail: members.length || invites.length ? user.email : null, members: members.map((m) => m.email), invites, pending };
  }

  async invite(user: User, rawEmail: string): Promise<void> {
    if (await this.spaces.ownerOf(user.id)) throw new ServiceError(403, "members_cannot_invite");
    const email = rawEmail.trim().toLowerCase();
    if (same(email, user.email)) throw new ServiceError(400, "cannot_invite_yourself");
    const members = await this.spaces.members(user.id);
    const invites = await this.spaces.invites(user.id);
    if (invites.includes(email) || members.some((m) => same(m.email, email))) return; // already done
    if (members.length + invites.length >= LIMITS.maxSpaceInvites) throw new ServiceError(409, "too_many_invitations");
    await this.spaces.addInvite(user.id, email, this.clock.now());
  }

  async uninvite(user: User, rawEmail: string): Promise<void> {
    await this.spaces.removeInvite(user.id, rawEmail.trim().toLowerCase());
  }

  async join(user: User, ownerEmail: string): Promise<void> {
    if (await this.spaces.ownerOf(user.id)) throw new ServiceError(409, "already_in_a_space");
    if ((await this.spaces.members(user.id)).length) throw new ServiceError(409, "you_have_members");
    const owner = await this.users.findByEmail(ownerEmail.trim());
    // the same answer whether the owner does not exist or just did not invite you: no way to probe who has an account
    const invited = owner && (await this.spaces.invitesFor(user.email)).some((o) => o.id === owner.id);
    if (!owner || !invited) throw new ServiceError(404, "no_invitation");
    if ((await this.spaces.members(owner.id)).length >= LIMITS.maxSpaceMembers) throw new ServiceError(409, "space_full");
    await this.spaces.addMember(owner.id, user.id, user.email, this.clock.now());
  }

  async leave(user: User): Promise<void> {
    const ownerId = await this.spaces.ownerOf(user.id);
    if (!ownerId) throw new ServiceError(404, "not_a_member");
    await this.spaces.removeMember(ownerId, user.id);
  }

  async remove(owner: User, rawEmail: string): Promise<void> {
    const target = (await this.spaces.members(owner.id)).find((m) => same(m.email, rawEmail.trim()));
    if (!target) throw new ServiceError(404, "not_a_member");
    await this.spaces.removeMember(owner.id, target.id);
  }
}
