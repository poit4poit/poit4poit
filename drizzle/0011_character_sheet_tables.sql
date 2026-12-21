CREATE TABLE character_sheets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  preset TEXT NOT NULL DEFAULT 'basic',
  project_id INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE sheet_colors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sheet_id INTEGER NOT NULL,
  group_name TEXT NOT NULL,
  label TEXT NOT NULL,
  hex TEXT NOT NULL DEFAULT '#CCCCCC',
  note TEXT NOT NULL DEFAULT '',
  slot_key TEXT,
  sort INTEGER NOT NULL DEFAULT 0
);
