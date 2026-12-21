CREATE TABLE project_docs (
  project_id INTEGER PRIMARY KEY,
  markdown TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
