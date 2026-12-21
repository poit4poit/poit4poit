ALTER TABLE projects ADD COLUMN thumbnail_board_item_id INTEGER;
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN thumbnail_blob_key TEXT;
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN thumbnail_size_bytes INTEGER NOT NULL DEFAULT 0;
