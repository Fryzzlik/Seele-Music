ALTER TABLE seele_review_badges ADD COLUMN finished INTEGER NOT NULL DEFAULT 0;
ALTER TABLE seele_review_badges ADD COLUMN shown INTEGER NOT NULL DEFAULT 1;
ALTER TABLE seele_review_badges ADD COLUMN token TEXT;
CREATE UNIQUE INDEX seele_review_badges_token ON seele_review_badges(token) WHERE token IS NOT NULL;
