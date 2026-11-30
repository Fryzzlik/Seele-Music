CREATE TABLE volna_premium (
  account_id TEXT PRIMARY KEY NOT NULL,
  until_at INTEGER NOT NULL DEFAULT 0,
  plan TEXT,
  source TEXT,
  status TEXT,
  stripe_customer TEXT,
  stripe_subscription TEXT,
  updated_at INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX volna_premium_subscription ON volna_premium(stripe_subscription);
--> statement-breakpoint
CREATE TABLE volna_premium_events (
  id TEXT PRIMARY KEY NOT NULL,
  received_at INTEGER NOT NULL
);
--> statement-breakpoint
ALTER TABLE volna_listener_profiles ADD COLUMN style_json TEXT;
