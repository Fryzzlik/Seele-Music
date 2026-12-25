CREATE TABLE seele_listening_limits (
  account_id TEXT PRIMARY KEY,
  day INTEGER NOT NULL,
  listening_ms INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
