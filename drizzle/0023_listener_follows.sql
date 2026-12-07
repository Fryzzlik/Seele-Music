CREATE TABLE IF NOT EXISTS seele_listener_follows (
  followed_id TEXT NOT NULL,
  follower_id TEXT NOT NULL,
  PRIMARY KEY (followed_id, follower_id),
  CHECK (followed_id <> follower_id)
) WITHOUT ROWID;
