-- Targeted indexes matching repo query filters, joins, and sort orders (zero temp B-tree sorts on hot reads).

-- Covers MetricsRepoImpl.list(): WHERE source = 'insights_job' ORDER BY publication_id, at, post_id
CREATE INDEX IF NOT EXISTS social_post_metrics_insights
  ON social_post_metrics(publication_id, at, post_id)
  WHERE source = 'insights_job';

-- Covers DashboardSnapshotsRepo.prune(): DELETE WHERE source = 'dashboard' AND at < ?
DROP INDEX IF EXISTS social_post_metrics_at;
CREATE INDEX IF NOT EXISTS social_post_metrics_dashboard_at
  ON social_post_metrics(at)
  WHERE source = 'dashboard';

-- Covers SourceRepoImpl.list(): ORDER BY kind, name
CREATE INDEX IF NOT EXISTS trend_sources_kind_name
  ON trend_sources(kind, name);
