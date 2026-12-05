-- What each push service answered, newest 100 kept. Lets a failing notification be diagnosed.
CREATE TABLE push_log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      INTEGER NOT NULL,
  user_id TEXT    NOT NULL,
  host    TEXT    NOT NULL,
  status  INTEGER NOT NULL,
  outcome TEXT    NOT NULL,
  detail  TEXT    NOT NULL
);
