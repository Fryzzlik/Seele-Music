CREATE TABLE seele_uploads (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  terms TEXT NOT NULL,
  size INTEGER NOT NULL,
  created INTEGER NOT NULL,
  published INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX seele_uploads_owner ON seele_uploads(owner, created);
CREATE TABLE seele_upload_parts (
  track TEXT NOT NULL REFERENCES seele_uploads(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  audio BLOB NOT NULL,
  PRIMARY KEY(track, part)
);
CREATE TABLE seele_public_playlists (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  title TEXT NOT NULL,
  terms TEXT NOT NULL,
  tracks TEXT NOT NULL,
  count INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX seele_public_playlists_owner ON seele_public_playlists(owner);
