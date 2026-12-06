CREATE INDEX seele_creator_plays_slot ON seele_creator_plays(slot, track);

CREATE TABLE seele_playlist_views (
  playlist TEXT NOT NULL REFERENCES seele_public_playlists(id) ON DELETE CASCADE,
  day INTEGER NOT NULL,
  listener TEXT NOT NULL,
  PRIMARY KEY(day, playlist, listener)
);
CREATE INDEX seele_playlist_views_playlist ON seele_playlist_views(playlist);
