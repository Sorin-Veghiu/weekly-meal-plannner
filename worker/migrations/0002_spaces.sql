-- A shared space is identified by its owner: members read and write the owner's plans, recipes and recipe edits.
-- The owner has no row of their own here; a space exists while it has members or open invitations.

-- One space per person at most (user_id is unique), so "which data do I see?" always has one answer.
CREATE TABLE space_members (
  owner_id  TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_id   TEXT    NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, user_id)
) WITHOUT ROWID;

-- An invitation is for an email address, so it works before that person has ever signed in. Emails are stored lowercase.
CREATE TABLE space_invites (
  owner_id   TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email      TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, email)
) WITHOUT ROWID;

CREATE INDEX space_invites_email ON space_invites (email);
