ALTER TABLE volna_members ADD COLUMN email TEXT;
--> statement-breakpoint
ALTER TABLE volna_members ADD COLUMN music_onboarded_at INTEGER;
--> statement-breakpoint
CREATE TABLE volna_identities (
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES volna_members(id),
  email TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, subject)
);
--> statement-breakpoint
CREATE INDEX volna_identities_by_account ON volna_identities(account_id);
--> statement-breakpoint
CREATE TABLE volna_passwords (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES volna_members(id),
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  iterations INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE volna_app_pairs (
  pair_digest TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES volna_members(id),
  expires_at INTEGER NOT NULL
);
