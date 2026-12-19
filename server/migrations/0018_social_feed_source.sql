-- Rename metric source value 'dashboard' -> 'social_feed' and replace its partial index.
UPDATE social_post_metrics SET source = 'social_feed' WHERE source = 'dashboard';

DROP INDEX IF EXISTS social_post_metrics_dashboard_at;
CREATE INDEX IF NOT EXISTS social_post_metrics_feed_at
  ON social_post_metrics(at)
  WHERE source = 'social_feed';
