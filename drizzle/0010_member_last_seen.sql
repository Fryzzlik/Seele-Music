ALTER TABLE volna_members ADD COLUMN last_seen_at INTEGER;
--> statement-breakpoint
CREATE INDEX volna_members_last_seen ON volna_members(last_seen_at);
