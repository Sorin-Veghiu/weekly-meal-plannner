-- What people changed in a shared space, so the other person can see what happened (newest 200 per space kept).
CREATE TABLE activity (
  id       TEXT PRIMARY KEY,
  scope    TEXT    NOT NULL,
  actor_id TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at       INTEGER NOT NULL,
  ro       TEXT    NOT NULL,
  en       TEXT    NOT NULL,
  url      TEXT    NOT NULL
);
CREATE INDEX activity_scope_at ON activity (scope, at DESC);
