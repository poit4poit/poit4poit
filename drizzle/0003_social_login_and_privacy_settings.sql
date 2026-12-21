ALTER TABLE settings ADD COLUMN auth_provider TEXT;
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN profile_public INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN analytics_opt_in INTEGER NOT NULL DEFAULT 0;
