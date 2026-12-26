ALTER TABLE seele_listening_limits ADD COLUMN heard TEXT NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE volna_listener_profiles ADD COLUMN repeat_ms INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE volna_listening_weeks ADD COLUMN repeat_ms INTEGER NOT NULL DEFAULT 0;
