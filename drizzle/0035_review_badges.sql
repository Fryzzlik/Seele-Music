CREATE TABLE seele_review_badges (
  account_id TEXT NOT NULL,
  year INTEGER NOT NULL,
  PRIMARY KEY (account_id, year)
) WITHOUT ROWID;
