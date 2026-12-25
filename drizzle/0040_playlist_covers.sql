ALTER TABLE seele_public_playlists ADD COLUMN cover_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE seele_public_playlists ADD COLUMN cover_size INTEGER NOT NULL DEFAULT 0;
CREATE TABLE seele_playlist_covers (
  playlist TEXT NOT NULL REFERENCES seele_public_playlists(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  part INTEGER NOT NULL,
  image BLOB NOT NULL,
  PRIMARY KEY(playlist, version, part)
);
