-- Split studio_ideas.data JSON into normalized columns + studio_idea_slides child table.
-- Eliminates duplicated id/post_id/status/created_at and merges parallel media[]/ideas[] arrays by media_index.

CREATE TABLE studio_ideas_new (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  media_index INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  error TEXT,
  created_at INTEGER NOT NULL
);

INSERT INTO studio_ideas_new (id, post_id, media_index, status, error, created_at)
SELECT
  id,
  post_id,
  COALESCE(CAST(json_extract(data, '$.mediaIndex') AS INTEGER), 0),
  status,
  json_extract(data, '$.error'),
  created_at
FROM studio_ideas;

CREATE TABLE studio_idea_slides (
  idea_id TEXT NOT NULL,
  media_index INTEGER NOT NULL,
  media_type TEXT NOT NULL,
  url TEXT,
  thumbnail_url TEXT,
  prompt_kind TEXT,
  prompt TEXT,
  scene_description TEXT,
  post_copy_draft TEXT,
  generated_at INTEGER,
  PRIMARY KEY (idea_id, media_index)
);

CREATE INDEX studio_idea_slides_prompt_kind ON studio_idea_slides(prompt_kind) WHERE prompt_kind IS NOT NULL;

INSERT INTO studio_idea_slides (
  idea_id,
  media_index,
  media_type,
  url,
  thumbnail_url,
  prompt_kind,
  prompt,
  scene_description,
  post_copy_draft,
  generated_at
)
SELECT * FROM (
  SELECT
    i.id AS idea_id,
    CAST(m.key AS INTEGER) AS media_index,
    COALESCE(json_extract(m.value, '$.type'), 'IMAGE') AS media_type,
    json_extract(m.value, '$.url') AS url,
    json_extract(m.value, '$.thumbnailUrl') AS thumbnail_url,
    json_extract(i.data, '$.ideas[' || m.key || '].kind') AS prompt_kind,
    json_extract(i.data, '$.ideas[' || m.key || '].prompt') AS prompt,
    json_extract(i.data, '$.ideas[' || m.key || '].brief') AS scene_description,
    json_extract(i.data, '$.ideas[' || m.key || '].draft') AS post_copy_draft,
    CAST(json_extract(i.data, '$.ideas[' || m.key || '].at') AS INTEGER) AS generated_at
  FROM studio_ideas i, json_each(i.data, '$.media') m
) WHERE true
ON CONFLICT (idea_id, media_index) DO NOTHING;

DROP TABLE studio_ideas;
ALTER TABLE studio_ideas_new RENAME TO studio_ideas;
CREATE INDEX studio_ideas_created_at ON studio_ideas(created_at DESC, id);
