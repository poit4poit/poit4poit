CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '#2f7d5c',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE sns_feed_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL UNIQUE,
  blob_key TEXT,
  posted_at TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  fetched_at INTEGER NOT NULL
);
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN sns_feed_requested_at INTEGER;
