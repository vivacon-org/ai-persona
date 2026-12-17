-- Migration number: 0009 	 2026-12-16T07:24:11.956Z
CREATE TABLE post_dashboard_snapshots (
  platform TEXT NOT NULL,
  post_id TEXT NOT NULL,
  bucket INTEGER NOT NULL,
  at INTEGER NOT NULL,
  counts TEXT NOT NULL,
  PRIMARY KEY (platform, post_id, bucket)
);

CREATE INDEX post_dashboard_snapshots_at ON post_dashboard_snapshots (at);
