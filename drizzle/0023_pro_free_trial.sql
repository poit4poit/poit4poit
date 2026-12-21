ALTER TABLE settings ADD COLUMN pro_trial_ends_at integer;
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN plan_before_trial text;
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN pro_trial_used integer NOT NULL DEFAULT 0;
