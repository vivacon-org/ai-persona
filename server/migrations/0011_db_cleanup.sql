-- Database cleanup:
-- 1. Add api_calls(at) index for countAll(since) and prune(before).
-- 2. Rename trends/studio/publishing/hashtag tables to explicit module prefixes:
--      sources -> trend_sources
--      source_stats -> trend_source_stats
--      posts -> trend_posts
--      snapshots -> trend_post_snapshots
--      candidates -> studio_ideas
--      results -> studio_assets
--      publications -> studio_publications (with scheduled_at & updated_at columns)
--      hashtags -> hashtag_quota (with platform column, PK (platform, name))
-- 3. Unify post_dashboard_snapshots + post_metrics into social_posts + social_post_metrics.

-- 1. api_calls index
CREATE INDEX IF NOT EXISTS api_calls_at ON api_calls(at);

-- 2a. Trends tables
ALTER TABLE sources RENAME TO trend_sources;

ALTER TABLE source_stats RENAME TO trend_source_stats;
DROP INDEX IF EXISTS source_stats_at;
CREATE INDEX IF NOT EXISTS trend_source_stats_at ON trend_source_stats(at);

ALTER TABLE posts RENAME TO trend_posts;
DROP INDEX IF EXISTS posts_first_seen;
DROP INDEX IF EXISTS posts_status_source;
DROP INDEX IF EXISTS posts_posted_at;
CREATE INDEX IF NOT EXISTS trend_posts_first_seen ON trend_posts(first_seen_at);
CREATE INDEX IF NOT EXISTS trend_posts_status_source ON trend_posts(status, source_id);
CREATE INDEX IF NOT EXISTS trend_posts_posted_at ON trend_posts(posted_at);

ALTER TABLE snapshots RENAME TO trend_post_snapshots;

-- 2b. Studio tables
ALTER TABLE candidates RENAME TO studio_ideas;
DROP INDEX IF EXISTS candidates_created_at;
CREATE INDEX IF NOT EXISTS studio_ideas_created_at ON studio_ideas(created_at DESC, id);

ALTER TABLE results RENAME TO studio_assets;
DROP INDEX IF EXISTS results_created_at;
CREATE INDEX IF NOT EXISTS studio_assets_created_at ON studio_assets(created_at DESC, id);

-- 2c. studio_publications (promote scheduled_at & updated_at out of JSON)
CREATE TABLE studio_publications (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  scheduled_at INTEGER,
  updated_at INTEGER NOT NULL
);

INSERT INTO studio_publications (id, data, status, created_at, scheduled_at, updated_at)
SELECT
  id,
  data,
  status,
  created_at,
  CAST(json_extract(data, '$.scheduledAt') AS INTEGER),
  COALESCE(CAST(json_extract(data, '$.updatedAt') AS INTEGER), created_at)
FROM publications;

DROP TABLE publications;

CREATE INDEX studio_publications_created_at ON studio_publications(created_at DESC, id);
CREATE INDEX studio_publications_status_scheduled ON studio_publications(status, scheduled_at);
CREATE INDEX studio_publications_status_updated ON studio_publications(status, updated_at);

-- 2d. hashtag_quota (add platform column)
CREATE TABLE hashtag_quota (
  platform TEXT NOT NULL DEFAULT 'instagram',
  name TEXT NOT NULL,
  ig_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  used_at INTEGER,
  PRIMARY KEY (platform, name)
);

INSERT INTO hashtag_quota (platform, name, ig_id, created_at, used_at)
SELECT 'instagram', name, ig_id, created_at, used_at
FROM hashtags;

DROP TABLE hashtags;

-- 3. Unified social_posts & social_post_metrics
CREATE TABLE social_posts (
  platform TEXT NOT NULL,
  post_id TEXT NOT NULL,
  publication_id TEXT,
  permalink TEXT,
  title TEXT,
  published_at INTEGER,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  PRIMARY KEY (platform, post_id)
);

CREATE INDEX social_posts_publication ON social_posts(publication_id) WHERE publication_id IS NOT NULL;

CREATE TABLE social_post_metrics (
  platform TEXT NOT NULL,
  post_id TEXT NOT NULL,
  bucket INTEGER NOT NULL,
  source TEXT NOT NULL,
  at INTEGER NOT NULL,
  publication_id TEXT,
  reach INTEGER,
  likes INTEGER,
  comments INTEGER,
  saved INTEGER,
  shares INTEGER,
  views INTEGER,
  reactions INTEGER,
  extra TEXT,
  error TEXT,
  PRIMARY KEY (platform, post_id, bucket, source)
);

CREATE INDEX social_post_metrics_at ON social_post_metrics(at);
CREATE INDEX social_post_metrics_publication ON social_post_metrics(publication_id, at) WHERE publication_id IS NOT NULL;

-- Backfill social_posts from studio_publications results (exact Studio origin link)
INSERT INTO social_posts (platform, post_id, publication_id, permalink, title, published_at, first_seen_at, last_seen_at)
SELECT * FROM (
  SELECT
    json_extract(r.value, '$.platform') AS platform,
    json_extract(r.value, '$.id') AS post_id,
    p.id AS publication_id,
    json_extract(r.value, '$.permalink') AS permalink,
    json_extract(p.data, '$.caption') AS title,
    COALESCE(CAST(json_extract(p.data, '$.publishedAt') AS INTEGER), p.created_at) AS published_at,
    COALESCE(CAST(json_extract(p.data, '$.publishedAt') AS INTEGER), p.created_at) AS first_seen_at,
    p.updated_at AS last_seen_at
  FROM studio_publications p, json_each(p.data, '$.results') r
  WHERE json_extract(r.value, '$.ok') = 1
    AND json_extract(r.value, '$.id') IS NOT NULL
    AND json_extract(r.value, '$.platform') IS NOT NULL
) WHERE true
ON CONFLICT (platform, post_id) DO UPDATE SET
  publication_id = excluded.publication_id,
  permalink = COALESCE(excluded.permalink, social_posts.permalink);

-- Backfill social_posts from post_metrics (where media_id is known)
INSERT INTO social_posts (platform, post_id, publication_id, first_seen_at, last_seen_at)
SELECT * FROM (
  SELECT
    'instagram' AS platform,
    media_id AS post_id,
    publication_id,
    MIN(at) AS first_seen_at,
    MAX(at) AS last_seen_at
  FROM post_metrics
  WHERE media_id IS NOT NULL
  GROUP BY media_id, publication_id
) WHERE true
ON CONFLICT (platform, post_id) DO UPDATE SET
  publication_id = COALESCE(social_posts.publication_id, excluded.publication_id),
  first_seen_at = MIN(social_posts.first_seen_at, excluded.first_seen_at),
  last_seen_at = MAX(social_posts.last_seen_at, excluded.last_seen_at);

-- Backfill social_posts from post_dashboard_snapshots (external/native posts keep publication_id NULL)
INSERT INTO social_posts (platform, post_id, publication_id, first_seen_at, last_seen_at)
SELECT * FROM (
  SELECT
    platform,
    post_id,
    NULL AS publication_id,
    MIN(at) AS first_seen_at,
    MAX(at) AS last_seen_at
  FROM post_dashboard_snapshots
  GROUP BY platform, post_id
) WHERE true
ON CONFLICT (platform, post_id) DO UPDATE SET
  first_seen_at = MIN(social_posts.first_seen_at, excluded.first_seen_at),
  last_seen_at = MAX(social_posts.last_seen_at, excluded.last_seen_at);

-- Backfill social_post_metrics from post_dashboard_snapshots
INSERT INTO social_post_metrics (
  platform, post_id, bucket, source, at, publication_id,
  reach, likes, comments, saved, shares, views, reactions, extra, error
)
SELECT * FROM (
  SELECT
    s.platform,
    s.post_id,
    s.bucket,
    'dashboard' AS source,
    s.at,
    sp.publication_id,
    CAST(json_extract(s.counts, '$.reach') AS INTEGER) AS reach,
    CAST(json_extract(s.counts, '$.likes') AS INTEGER) AS likes,
    CAST(json_extract(s.counts, '$.comments') AS INTEGER) AS comments,
    CAST(json_extract(s.counts, '$.saved') AS INTEGER) AS saved,
    CAST(json_extract(s.counts, '$.shares') AS INTEGER) AS shares,
    CAST(json_extract(s.counts, '$.views') AS INTEGER) AS views,
    CAST(json_extract(s.counts, '$.reactions') AS INTEGER) AS reactions,
    NULL AS extra,
    NULL AS error
  FROM post_dashboard_snapshots s
  LEFT JOIN social_posts sp ON sp.platform = s.platform AND sp.post_id = s.post_id
) WHERE true
ON CONFLICT (platform, post_id, bucket, source) DO UPDATE SET
  at = excluded.at,
  reach = excluded.reach,
  likes = excluded.likes,
  comments = excluded.comments,
  saved = excluded.saved,
  shares = excluded.shares,
  views = excluded.views,
  reactions = excluded.reactions
WHERE excluded.at >= social_post_metrics.at;

-- Backfill social_post_metrics from post_metrics
INSERT INTO social_post_metrics (
  platform, post_id, bucket, source, at, publication_id,
  reach, likes, comments, saved, shares, views, reactions, extra, error
)
SELECT * FROM (
  SELECT
    'instagram' AS platform,
    COALESCE(media_id, 'pub:' || publication_id) AS post_id,
    CAST(at / 3600000 AS INTEGER) AS bucket,
    'insights_job' AS source,
    at,
    publication_id,
    reach,
    likes,
    comments,
    saved,
    shares,
    views,
    NULL AS reactions,
    NULL AS extra,
    error
  FROM post_metrics
) WHERE true
ON CONFLICT (platform, post_id, bucket, source) DO UPDATE SET
  at = excluded.at,
  publication_id = excluded.publication_id,
  reach = excluded.reach,
  likes = excluded.likes,
  comments = excluded.comments,
  saved = excluded.saved,
  shares = excluded.shares,
  views = excluded.views,
  error = excluded.error
WHERE excluded.at >= social_post_metrics.at;

DROP TABLE post_dashboard_snapshots;
DROP TABLE post_metrics;
