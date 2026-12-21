CREATE TABLE portfolio_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL DEFAULT '',
  blob_key TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  span INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
ALTER TABLE branding ADD COLUMN portfolio_columns INTEGER NOT NULL DEFAULT 3;
--> statement-breakpoint
ALTER TABLE branding ADD COLUMN portfolio_ratio TEXT NOT NULL DEFAULT '1:1';
--> statement-breakpoint
DROP TABLE sns_feed_items;
--> statement-breakpoint
ALTER TABLE settings DROP COLUMN sns_feed_requested_at;
