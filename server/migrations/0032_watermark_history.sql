-- Migration number: 0032 	 2026-12-24T12:00:00.000Z
-- The watermark tool's media list and every attempt on it (Node only: on Cloudflare both tables stay empty).
-- The files themselves are in web-data/watermark. Times are Unix milliseconds.

-- removed_at: taken off the list and its files deleted. The row stays, so its attempts keep a name in the history.
CREATE TABLE watermark_items (
  persona_id TEXT NOT NULL,
  id TEXT NOT NULL,
  mode TEXT NOT NULL,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  duration_sec REAL,
  created_at INTEGER NOT NULL,
  removed_at INTEGER,
  PRIMARY KEY (persona_id, id)
);
CREATE INDEX watermark_items_list ON watermark_items(persona_id, mode, position, id) WHERE removed_at IS NULL;

-- saved_at: last written while running, so an attempt cut off by a restart has an end time.
-- logs: JSON array of lines. details: JSON with the script exported or prepared by the attempt.
CREATE TABLE watermark_attempts (
  persona_id TEXT NOT NULL,
  id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  status TEXT NOT NULL,
  model TEXT,
  script_id TEXT,
  script_version INTEGER,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  saved_at INTEGER NOT NULL,
  phase TEXT NOT NULL,
  error TEXT,
  result_name TEXT,
  result_mime TEXT,
  result_bytes INTEGER,
  details TEXT,
  logs TEXT NOT NULL,
  PRIMARY KEY (persona_id, id)
);
CREATE INDEX watermark_attempts_history ON watermark_attempts(persona_id, mode, started_at DESC, id DESC);
CREATE INDEX watermark_attempts_item ON watermark_attempts(persona_id, item_id, started_at DESC, id DESC);
