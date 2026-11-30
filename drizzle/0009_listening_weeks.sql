CREATE TABLE volna_listening_weeks (
  account_id TEXT NOT NULL,
  week INTEGER NOT NULL,
  listening_ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, week)
);
--> statement-breakpoint
CREATE INDEX volna_listening_weeks_rank ON volna_listening_weeks(week, listening_ms DESC, account_id);
