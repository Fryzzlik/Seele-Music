CREATE TABLE volna_members (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER,
  disabled_at INTEGER,
  invite_digest TEXT UNIQUE,
  invite_expires_at INTEGER
);
--> statement-breakpoint
CREATE TABLE volna_sessions (
  token_digest TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES volna_members(id),
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX volna_sessions_by_account ON volna_sessions(account_id, expires_at);
--> statement-breakpoint
CREATE INDEX volna_sessions_by_expiry ON volna_sessions(expires_at);
--> statement-breakpoint
CREATE TABLE volna_login_limits (
  bucket TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX volna_login_limits_by_expiry ON volna_login_limits(expires_at);
