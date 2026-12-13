-- Applied by "wrangler d1 migrations apply" on Cloudflare and by openNodeSql on the Mac. Never edit a file once applied: add a new one.
CREATE TABLE sources (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, active INTEGER NOT NULL,
  added_at INTEGER NOT NULL, last_fetched_at INTEGER, last_error TEXT);
CREATE TABLE posts (id TEXT PRIMARY KEY, source_id TEXT NOT NULL, username TEXT, permalink TEXT NOT NULL,
  media_type TEXT NOT NULL, product_type TEXT, caption TEXT NOT NULL, posted_at INTEGER NOT NULL, media TEXT NOT NULL,
  likes INTEGER, comments INTEGER NOT NULL, first_seen_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL, status TEXT NOT NULL);
CREATE INDEX posts_first_seen ON posts(first_seen_at);
CREATE TABLE snapshots (post_id TEXT NOT NULL, at INTEGER NOT NULL, likes INTEGER, comments INTEGER NOT NULL,
  PRIMARY KEY (post_id, at));
CREATE TABLE candidates (id TEXT PRIMARY KEY, post_id TEXT NOT NULL, data TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE results (id TEXT PRIMARY KEY, candidate_id TEXT NOT NULL, file TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE publications (id TEXT PRIMARY KEY, data TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE hashtags (name TEXT PRIMARY KEY, ig_id TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE api_calls (model TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX api_calls_model_at ON api_calls(model, at);
