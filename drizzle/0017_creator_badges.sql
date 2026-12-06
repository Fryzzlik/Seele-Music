CREATE TABLE seele_creator_plays (
  track TEXT NOT NULL,
  listener TEXT NOT NULL,
  slot INTEGER NOT NULL,
  author TEXT NOT NULL,
  PRIMARY KEY(track, listener, slot)
);
CREATE INDEX seele_creator_plays_author ON seele_creator_plays(author, slot);
