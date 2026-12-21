CREATE TABLE IF NOT EXISTS seele_privacy (
  account_id TEXT PRIMARY KEY,
  followers TEXT NOT NULL DEFAULT 'all' CHECK (followers IN ('all','me')),
  searchable INTEGER NOT NULL DEFAULT 1
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS seele_privacy_hidden ON seele_privacy(account_id) WHERE searchable=0;
CREATE TABLE IF NOT EXISTS seele_blocks (
  blocker TEXT NOT NULL,
  blocked TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (blocker, blocked),
  CHECK (blocker <> blocked)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS seele_blocks_blocked ON seele_blocks(blocked);
CREATE TABLE IF NOT EXISTS seele_avatar_hidden (
  account_id TEXT NOT NULL,
  viewer TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (account_id, viewer),
  CHECK (account_id <> viewer)
) WITHOUT ROWID;
