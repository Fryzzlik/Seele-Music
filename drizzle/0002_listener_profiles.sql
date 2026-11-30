CREATE TABLE volna_listener_profiles (
  account_id TEXT PRIMARY KEY NOT NULL,
  nickname TEXT,
  avatar_key TEXT UNIQUE,
  avatar_jpeg TEXT,
  listening_ms INTEGER NOT NULL DEFAULT 0,
  last_listened_at INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX volna_listener_rank ON volna_listener_profiles(listening_ms DESC, account_id);
