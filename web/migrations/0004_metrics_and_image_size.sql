ALTER TABLE hashtags ADD COLUMN used_at INTEGER;
ALTER TABLE results ADD COLUMN width INTEGER;
ALTER TABLE results ADD COLUMN height INTEGER;
ALTER TABLE results ADD COLUMN bytes INTEGER;
CREATE TABLE post_metrics (publication_id TEXT NOT NULL, at INTEGER NOT NULL, media_id TEXT, reach INTEGER, likes INTEGER,
  comments INTEGER, saved INTEGER, shares INTEGER, views INTEGER, error TEXT, PRIMARY KEY (publication_id, at));
CREATE TABLE source_stats (source_id TEXT NOT NULL, at INTEGER NOT NULL, followers INTEGER NOT NULL, PRIMARY KEY (source_id, at));
