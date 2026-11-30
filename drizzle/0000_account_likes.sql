CREATE TABLE volna_profiles (
  account_id TEXT PRIMARY KEY NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE volna_account_likes (
  account_id TEXT NOT NULL REFERENCES volna_profiles(account_id),
  track_key TEXT NOT NULL,
  track_json TEXT,
  liked_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, track_key)
);
--> statement-breakpoint
CREATE INDEX volna_likes_by_account ON volna_account_likes (account_id, liked_at);
--> statement-breakpoint
CREATE TABLE volna_like_operations (
  account_id TEXT NOT NULL REFERENCES volna_profiles(account_id),
  operation_id TEXT NOT NULL,
  PRIMARY KEY (account_id, operation_id)
);

