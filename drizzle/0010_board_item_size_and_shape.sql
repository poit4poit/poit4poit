ALTER TABLE board_items ADD COLUMN width REAL;
--> statement-breakpoint
ALTER TABLE board_items ADD COLUMN height REAL;
--> statement-breakpoint
ALTER TABLE board_items ADD COLUMN color TEXT NOT NULL DEFAULT '';
