CREATE TABLE volna_music_apps (
  id INTEGER PRIMARY KEY CHECK(id=1),
  revision TEXT NOT NULL,
  credentials TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE volna_music_links (
  account_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  revision TEXT NOT NULL,
  token TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  refresh_until INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(account_id, provider)
);
--> statement-breakpoint
CREATE TABLE volna_music_oauth (
  state_digest TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  revision TEXT NOT NULL,
  verifier TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX volna_music_oauth_expiry ON volna_music_oauth(expires_at);
