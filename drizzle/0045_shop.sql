CREATE TABLE seele_purchases (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  item TEXT NOT NULL DEFAULT '',
  target TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL,
  created INTEGER NOT NULL,
  applied INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX seele_purchases_open ON seele_purchases(applied, created);
--> statement-breakpoint
CREATE INDEX seele_purchases_account ON seele_purchases(account_id, created);
--> statement-breakpoint
CREATE TABLE seele_seasonal (
  account_id TEXT NOT NULL,
  item TEXT NOT NULL,
  effect INTEGER NOT NULL DEFAULT 0,
  ring INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(account_id, item)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE seele_supporters (
  account_id TEXT PRIMARY KEY,
  total INTEGER NOT NULL DEFAULT 0,
  color TEXT NOT NULL DEFAULT ''
) WITHOUT ROWID;
--> statement-breakpoint
ALTER TABLE volna_premium ADD COLUMN gift_until_at INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE volna_listener_profiles ADD COLUMN gift_notice TEXT NOT NULL DEFAULT '[]';
