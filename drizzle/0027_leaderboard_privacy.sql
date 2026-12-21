ALTER TABLE seele_privacy ADD COLUMN leaderboard INTEGER NOT NULL DEFAULT 1;
CREATE INDEX IF NOT EXISTS seele_privacy_no_leaderboard ON seele_privacy(account_id) WHERE leaderboard=0;
