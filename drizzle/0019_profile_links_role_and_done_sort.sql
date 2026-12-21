ALTER TABLE projects ADD COLUMN done_sort integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE branding ADD COLUMN role text NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE profile_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
INSERT INTO profile_links (url, sort, created_at)
SELECT youtube_url, 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000 FROM branding WHERE trim(youtube_url) <> '';
--> statement-breakpoint
INSERT INTO profile_links (url, sort, created_at)
SELECT instagram_url, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000 FROM branding WHERE trim(instagram_url) <> '';
--> statement-breakpoint
INSERT INTO profile_links (url, sort, created_at)
SELECT artstation_url, 2, CAST(strftime('%s', 'now') AS INTEGER) * 1000 FROM branding WHERE trim(artstation_url) <> '';
--> statement-breakpoint
INSERT INTO profile_links (url, sort, created_at)
SELECT x_url, 3, CAST(strftime('%s', 'now') AS INTEGER) * 1000 FROM branding WHERE trim(x_url) <> '';
