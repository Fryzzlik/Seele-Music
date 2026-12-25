CREATE TABLE seele_listening_tracks (
  account_id TEXT NOT NULL,
  month INTEGER NOT NULL,
  track_key TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT '',
  genre TEXT NOT NULL DEFAULT '',
  cover TEXT NOT NULL DEFAULT '',
  listening_ms INTEGER NOT NULL DEFAULT 0,
  plays INTEGER NOT NULL DEFAULT 0,
  first_at INTEGER NOT NULL DEFAULT 0,
  last_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, track_key, month)
) WITHOUT ROWID;
