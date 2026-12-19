-- Rename metric source value 'social_feed' -> 'analytics' and replace its partial index.
UPDATE social_post_metrics SET source = 'analytics' WHERE source = 'social_feed';

DROP INDEX IF EXISTS social_post_metrics_feed_at;
CREATE INDEX IF NOT EXISTS social_post_metrics_analytics_at
  ON social_post_metrics(at)
  WHERE source = 'analytics';
