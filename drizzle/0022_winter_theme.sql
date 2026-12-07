CREATE TABLE seele_site_settings (
  key TEXT PRIMARY KEY NOT NULL,
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1))
);
INSERT INTO seele_site_settings (key, enabled) VALUES ('winter', 1);
