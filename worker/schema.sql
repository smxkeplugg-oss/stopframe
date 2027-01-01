-- Stopframe D1 schema (database: stopframe-db)
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  fps INTEGER NOT NULL,
  frame_count INTEGER NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  settings TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS frames (
  project_id TEXT NOT NULL,
  idx INTEGER NOT NULL,
  data_url TEXT NOT NULL,
  PRIMARY KEY (project_id, idx)
);

CREATE TABLE IF NOT EXISTS counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_projects_created ON projects(created_at DESC);
