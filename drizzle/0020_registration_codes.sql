CREATE TABLE volna_registration_codes (
  email_key TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  digest TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  resend_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX volna_registration_codes_expiry ON volna_registration_codes(expires_at);
