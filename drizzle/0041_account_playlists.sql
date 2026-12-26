CREATE TABLE seele_account_playlists (
  account_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  public_id TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL DEFAULT 0,
  tracks BLOB,
  revision INTEGER NOT NULL DEFAULT 1,
  deleted INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL,
  cover_version INTEGER NOT NULL DEFAULT 0,
  cover_size INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(account_id, id)
);
CREATE TABLE seele_account_playlist_covers (
  account_id TEXT NOT NULL,
  playlist TEXT NOT NULL,
  version INTEGER NOT NULL,
  part INTEGER NOT NULL,
  image BLOB NOT NULL,
  PRIMARY KEY(account_id, playlist, version, part)
);
