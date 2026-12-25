-- Migration number: 0038 	 2026-12-25T05:00:00.000Z
-- Pictures and videos that the user's own browser makes for a persona, through the extension (modules/browser).
-- One link per persona: the extension proves itself with a key, of which only the SHA-256 is stored.
CREATE TABLE browser_links (
  persona_id TEXT NOT NULL PRIMARY KEY,
  key_hash TEXT NOT NULL,
  -- When a tab last asked for work, 0 when it never did.
  seen_at INTEGER NOT NULL,
  -- Why no job starts until the user presses Resume. NULL while it works.
  paused TEXT,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX browser_links_key ON browser_links(key_hash);

-- Rows are pruned after RETENTION_DAYS.browserJobs, their files (frames/) after a day.
CREATE TABLE browser_jobs (
  persona_id TEXT NOT NULL,
  id TEXT NOT NULL,
  -- SHA-256 of the order: the same order again gets the job it already has.
  request_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  prompt TEXT NOT NULL,
  tall INTEGER NOT NULL,
  -- JSON list of the stored pictures that go with the prompt.
  pictures TEXT NOT NULL,
  -- queued, running, done, taken, failed or cancelled.
  status TEXT NOT NULL,
  error TEXT,
  -- The tab that took it.
  worker TEXT,
  output_file TEXT,
  output_type TEXT,
  width INTEGER,
  height INTEGER,
  created_at INTEGER NOT NULL,
  -- When it got its status.
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (persona_id, id)
);
-- One open job per order, also when two requests add it at once.
CREATE UNIQUE INDEX browser_jobs_open ON browser_jobs(persona_id, request_key)
  WHERE status IN ('queued', 'running', 'done');
CREATE INDEX browser_jobs_status ON browser_jobs(persona_id, status, updated_at, id);
