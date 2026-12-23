-- Migration number: 0033 	 2026-12-24T13:00:00.000Z
-- Every file in the media store with its size, written by the store itself, so the storage limit of an account can be
-- checked in the same statement that counts a new file.
CREATE TABLE media_files (
  persona_id TEXT NOT NULL,
  file TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (persona_id, file)
);
-- The Storage page (largest first), and the sum per persona without reading the table.
CREATE INDEX media_files_size ON media_files(persona_id, bytes DESC, file DESC);

-- Files from before. A size that was never saved counts as 0.
INSERT INTO media_files (persona_id, file, bytes, created_at)
SELECT persona_id, file, COALESCE(bytes, 0), created_at FROM studio_idea_assets WHERE true
ON CONFLICT (persona_id, file) DO NOTHING;
INSERT INTO media_files (persona_id, file, bytes, created_at)
SELECT persona_id, file, COALESCE(bytes, 0), created_at FROM character_media WHERE true
ON CONFLICT (persona_id, file) DO NOTHING;

-- Finds what a stored file belongs to.
CREATE INDEX studio_idea_assets_file ON studio_idea_assets(persona_id, file);
CREATE INDEX character_media_file ON character_media(persona_id, file);
