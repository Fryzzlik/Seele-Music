ALTER TABLE volna_members ADD COLUMN email_two_step INTEGER NOT NULL DEFAULT 0;

CREATE TABLE volna_two_step_codes (
  account_id TEXT NOT NULL REFERENCES volna_members(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,
  challenge TEXT NOT NULL UNIQUE,
  digest TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  resend_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(account_id, purpose)
);
CREATE INDEX volna_two_step_codes_expiry ON volna_two_step_codes(expires_at);
