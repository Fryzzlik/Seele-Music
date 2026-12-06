ALTER TABLE seele_uploads ADD COLUMN cover_version INTEGER NOT NULL DEFAULT 0;
CREATE TABLE seele_upload_covers (
  track TEXT PRIMARY KEY REFERENCES seele_uploads(id) ON DELETE CASCADE,
  jpeg BLOB NOT NULL
);
