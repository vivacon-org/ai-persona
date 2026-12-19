-- Normalize studio_publications: drop giant JSON `data` blob and split into:
--   1. studio_publications         (common scalar columns + nullable platform_extra JSON)
--   2. studio_publication_assets   (ordered asset links: single image/video OR carousel, even across ideas)
--   3. studio_publication_targets  (one row per platform: merges platforms[] + results[] + nullable extra JSON)

CREATE TABLE studio_publications_new (
  id TEXT PRIMARY KEY,
  caption TEXT NOT NULL DEFAULT '',
  hashtags TEXT NOT NULL DEFAULT '[]',
  alt_text TEXT NOT NULL DEFAULT '',
  location_id TEXT,
  collaborators TEXT NOT NULL DEFAULT '[]',
  mode TEXT NOT NULL DEFAULT 'schedule',
  format TEXT,
  status TEXT NOT NULL,
  scheduled_at INTEGER,
  published_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  platform_extra TEXT
);

INSERT INTO studio_publications_new (
  id, caption, hashtags, alt_text, location_id, collaborators,
  mode, format, status, scheduled_at, published_at, created_at, updated_at, platform_extra
)
SELECT
  id,
  COALESCE(json_extract(data, '$.caption'), ''),
  COALESCE(json_extract(data, '$.hashtags'), '[]'),
  COALESCE(json_extract(data, '$.altText'), ''),
  json_extract(data, '$.locationId'),
  COALESCE(json_extract(data, '$.collaborators'), '[]'),
  COALESCE(json_extract(data, '$.mode'), 'schedule'),
  json_extract(data, '$.format'),
  status,
  scheduled_at,
  CAST(json_extract(data, '$.publishedAt') AS INTEGER),
  created_at,
  updated_at,
  NULL
FROM studio_publications;

CREATE TABLE studio_publication_assets (
  publication_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  asset_id TEXT NOT NULL,
  PRIMARY KEY (publication_id, position)
);

CREATE INDEX studio_publication_assets_asset ON studio_publication_assets(asset_id);

INSERT INTO studio_publication_assets (publication_id, position, asset_id)
SELECT * FROM (
  SELECT
    p.id AS publication_id,
    CAST(a.key AS INTEGER) AS position,
    CAST(a.value AS TEXT) AS asset_id
  FROM studio_publications p, json_each(p.data, '$.resultIds') a
  WHERE a.value IS NOT NULL
) WHERE true
ON CONFLICT (publication_id, position) DO NOTHING;

CREATE TABLE studio_publication_targets (
  publication_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  ok INTEGER,
  external_post_id TEXT,
  permalink TEXT,
  error TEXT,
  extra TEXT,
  PRIMARY KEY (publication_id, platform)
);

-- Seed target rows from platforms[] (ok = NULL while pending)
INSERT INTO studio_publication_targets (publication_id, platform, ok, external_post_id, permalink, error, extra)
SELECT * FROM (
  SELECT
    p.id AS publication_id,
    CAST(t.value AS TEXT) AS platform,
    NULL AS ok,
    NULL AS external_post_id,
    NULL AS permalink,
    NULL AS error,
    NULL AS extra
  FROM studio_publications p, json_each(p.data, '$.platforms') t
  WHERE t.value IS NOT NULL
) WHERE true
ON CONFLICT (publication_id, platform) DO NOTHING;

-- Overlay any existing results[] entries onto studio_publication_targets
INSERT INTO studio_publication_targets (publication_id, platform, ok, external_post_id, permalink, error, extra)
SELECT * FROM (
  SELECT
    p.id AS publication_id,
    json_extract(r.value, '$.platform') AS platform,
    CASE WHEN json_extract(r.value, '$.ok') = 1 THEN 1 ELSE 0 END AS ok,
    json_extract(r.value, '$.id') AS external_post_id,
    json_extract(r.value, '$.permalink') AS permalink,
    json_extract(r.value, '$.error') AS error,
    NULL AS extra
  FROM studio_publications p, json_each(p.data, '$.results') r
  WHERE json_extract(r.value, '$.platform') IS NOT NULL
) WHERE true
ON CONFLICT (publication_id, platform) DO UPDATE SET
  ok = excluded.ok,
  external_post_id = excluded.external_post_id,
  permalink = excluded.permalink,
  error = excluded.error;

DROP TABLE studio_publications;
ALTER TABLE studio_publications_new RENAME TO studio_publications;

CREATE INDEX studio_publications_created_at ON studio_publications(created_at DESC, id);
CREATE INDEX studio_publications_status_scheduled ON studio_publications(status, scheduled_at);
CREATE INDEX studio_publications_status_updated ON studio_publications(status, updated_at);
