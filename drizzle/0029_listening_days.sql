CREATE TABLE volna_listening_days (
  account_id TEXT NOT NULL,
  day INTEGER NOT NULL,
  listening_ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, day)
) WITHOUT ROWID;
--> statement-breakpoint
INSERT INTO volna_listening_days(account_id,day,listening_ms) SELECT account_id,week*7-3,listening_ms FROM volna_listening_weeks WHERE listening_ms>0;
