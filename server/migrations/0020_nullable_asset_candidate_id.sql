-- Make studio_idea_assets.candidate_id nullable so direct-uploaded media uses NULL instead of empty string.
CREATE TABLE studio_idea_assets_new (
  id TEXT PRIMARY KEY,
  candidate_id TEXT,
  file TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  media_index INTEGER,
  width INTEGER,
  height INTEGER,
  bytes INTEGER,
  status_at INTEGER
);

INSERT INTO studio_idea_assets_new (
  id, candidate_id, file, status, created_at, media_index, width, height, bytes, status_at
)
SELECT
  id,
  NULLIF(candidate_id, ''),
  file,
  status,
  created_at,
  media_index,
  width,
  height,
  bytes,
  status_at
FROM studio_idea_assets;

DROP TABLE studio_idea_assets;
ALTER TABLE studio_idea_assets_new RENAME TO studio_idea_assets;
CREATE INDEX IF NOT EXISTS studio_idea_assets_created_at ON studio_idea_assets(created_at DESC, id);
