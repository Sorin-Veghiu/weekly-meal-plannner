-- Phones that agreed to receive notifications. One row per browser/phone (its push address is unique).
CREATE TABLE push_subscriptions (
  endpoint   TEXT PRIMARY KEY,
  user_id    TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh     TEXT    NOT NULL,
  auth       TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX push_subscriptions_user ON push_subscriptions (user_id);

-- The server's own key pair that proves to Apple/Google/Mozilla that notifications come from this app (VAPID).
-- Created on first use; there is only ever one row.
CREATE TABLE push_keys (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  public_key  TEXT    NOT NULL,
  private_jwk TEXT    NOT NULL,
  created_at  INTEGER NOT NULL
);

-- When this person last caused a notification, so a burst of edits sends one message, not twenty.
CREATE TABLE push_throttle (
  sender_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_at   INTEGER NOT NULL
);
