ALTER TABLE board_items ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE board_items ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
