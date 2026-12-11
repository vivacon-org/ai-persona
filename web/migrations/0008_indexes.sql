-- Indexes to avoid full table scans on D1 free tier (5M rows read/day).
CREATE INDEX IF NOT EXISTS posts_status_source ON posts(status, source_id);
CREATE INDEX IF NOT EXISTS posts_posted_at ON posts(posted_at);
CREATE INDEX IF NOT EXISTS source_stats_at ON source_stats(at);
CREATE INDEX IF NOT EXISTS candidates_created_at ON candidates(created_at DESC, id);
CREATE INDEX IF NOT EXISTS results_created_at ON results(created_at DESC, id);
CREATE INDEX IF NOT EXISTS publications_created_at ON publications(created_at DESC, id);
