ALTER TABLE board_items ADD COLUMN data TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE board_items ADD COLUMN visible INTEGER NOT NULL DEFAULT 1;
