ALTER TABLE volna_listener_profiles ADD COLUMN handle TEXT;
--> statement-breakpoint
ALTER TABLE volna_listener_profiles ADD COLUMN bio TEXT;
--> statement-breakpoint
ALTER TABLE volna_listener_profiles ADD COLUMN banner_key TEXT;
--> statement-breakpoint
ALTER TABLE volna_listener_profiles ADD COLUMN banner_jpeg TEXT;
--> statement-breakpoint
ALTER TABLE volna_listener_profiles ADD COLUMN pinned_json TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX volna_listener_handle ON volna_listener_profiles(handle);
