ALTER TABLE seele_creator_plays ADD COLUMN network TEXT;
--> statement-breakpoint
CREATE TABLE seele_listen_starts (
  listener TEXT PRIMARY KEY,
  track TEXT NOT NULL,
  started INTEGER NOT NULL
) WITHOUT ROWID;
