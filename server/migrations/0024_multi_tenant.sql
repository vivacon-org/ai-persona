-- Migration number: 0024 	 2026-12-22T09:00:00.000Z
-- Multi-tenant SaaS: self-service accounts (tenants, users, sessions, password resets), each tenant's own third-party
-- API keys (tenant_keys, encrypted by the app), and a tenant_id on every data table.
-- Every data table is rebuilt so tenant_id is NOT NULL, has no default and leads the primary key: an INSERT that
-- forgets the tenant fails instead of landing in somebody else's data, and the same Instagram post or preset id can
-- exist once per tenant. Rows that existed before this migration belong to the 'owner' tenant, made from the one
-- account of the single-user app (settings auth.email / auth.password).

CREATE TABLE tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  keys_version INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX users_email ON users(email);
CREATE INDEX users_tenant ON users(tenant_id, id);

-- id: SHA-256 of the session token (the cookie holds the token, the database only its hash).
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  user_agent TEXT
);
CREATE INDEX sessions_user ON sessions(user_id, id);
CREATE INDEX sessions_expires ON sessions(expires_at);

-- id: SHA-256 of the reset token sent by email. Single use (used_at), short-lived (expires_at).
CREATE TABLE password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX password_resets_user ON password_resets(user_id, created_at DESC, id);
CREATE INDEX password_resets_expires ON password_resets(expires_at);

-- value: "v1.<iv>.<AES-GCM ciphertext>", bound to (tenant_id, name). Never returned to the browser.
CREATE TABLE tenant_keys (
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, name)
);

-- The single-user app becomes the 'owner' tenant, and its account the owner's login (same password hash: same
-- APP_SECRET pepper). The tenant always exists, so rows copied below never point to a missing tenant.
INSERT INTO tenants (id, name, keys_version, created_at)
VALUES ('owner', 'Owner', 0, COALESCE((SELECT MIN(updated_at) FROM settings), 0));
INSERT INTO users (id, tenant_id, email, password_hash, failed_logins, locked_until, created_at, updated_at)
SELECT 'u_owner', 'owner', COALESCE((SELECT value FROM settings WHERE key = 'auth.email'), 'owner@localhost'), value, 0, 0,
  updated_at, updated_at
FROM settings WHERE key = 'auth.password';

CREATE TABLE settings_new (
  tenant_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, key)
);
INSERT INTO settings_new (tenant_id, key, value, updated_at) SELECT 'owner', key, value, updated_at FROM settings WHERE key NOT IN ('auth.email', 'auth.password', 'auth.sessionEpoch', 'state.loginLock');
DROP TABLE settings;
ALTER TABLE settings_new RENAME TO settings;

CREATE TABLE trend_sources_new (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  active INTEGER NOT NULL,
  added_at INTEGER NOT NULL,
  last_fetched_at INTEGER,
  last_error TEXT,
  next_cursor TEXT,
  PRIMARY KEY (tenant_id, id)
);
INSERT INTO trend_sources_new (tenant_id, id, kind, name, active, added_at, last_fetched_at, last_error, next_cursor) SELECT 'owner', id, kind, name, active, added_at, last_fetched_at, last_error, next_cursor FROM trend_sources;
DROP TABLE trend_sources;
ALTER TABLE trend_sources_new RENAME TO trend_sources;
CREATE INDEX trend_sources_kind_name ON trend_sources(tenant_id, kind, name, id);

CREATE TABLE trend_source_stats_new (
  tenant_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  followers INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, source_id, at)
);
INSERT INTO trend_source_stats_new (tenant_id, source_id, at, followers) SELECT 'owner', source_id, at, followers FROM trend_source_stats;
DROP TABLE trend_source_stats;
ALTER TABLE trend_source_stats_new RENAME TO trend_source_stats;
CREATE INDEX trend_source_stats_at ON trend_source_stats(tenant_id, at);

CREATE TABLE trend_posts_new (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  username TEXT,
  permalink TEXT NOT NULL,
  media_type TEXT NOT NULL,
  product_type TEXT,
  caption TEXT NOT NULL,
  posted_at INTEGER NOT NULL,
  media TEXT NOT NULL,
  likes INTEGER,
  comments INTEGER NOT NULL,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  status TEXT NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
INSERT INTO trend_posts_new (tenant_id, id, source_id, username, permalink, media_type, product_type, caption, posted_at, media, likes, comments, first_seen_at, last_seen_at, status) SELECT 'owner', id, source_id, username, permalink, media_type, product_type, caption, posted_at, media, likes, comments, first_seen_at, last_seen_at, status FROM trend_posts;
DROP TABLE trend_posts;
ALTER TABLE trend_posts_new RENAME TO trend_posts;
CREATE INDEX trend_posts_first_seen ON trend_posts(tenant_id, first_seen_at);
CREATE INDEX trend_posts_status_source ON trend_posts(tenant_id, status, source_id);
CREATE INDEX trend_posts_posted_at ON trend_posts(tenant_id, posted_at);

CREATE TABLE trend_post_snapshots_new (
  tenant_id TEXT NOT NULL,
  post_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  likes INTEGER,
  comments INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, post_id, at)
);
INSERT INTO trend_post_snapshots_new (tenant_id, post_id, at, likes, comments) SELECT 'owner', post_id, at, likes, comments FROM trend_post_snapshots;
DROP TABLE trend_post_snapshots;
ALTER TABLE trend_post_snapshots_new RENAME TO trend_post_snapshots;

CREATE TABLE api_calls_new (
  tenant_id TEXT NOT NULL,
  model TEXT NOT NULL,
  at INTEGER NOT NULL
);
INSERT INTO api_calls_new (tenant_id, model, at) SELECT 'owner', model, at FROM api_calls;
DROP TABLE api_calls;
ALTER TABLE api_calls_new RENAME TO api_calls;
CREATE INDEX api_calls_model_at ON api_calls(tenant_id, model, at);
CREATE INDEX api_calls_at ON api_calls(tenant_id, at);

CREATE TABLE hashtag_quota_new (
  tenant_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  name TEXT NOT NULL,
  external_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  used_at INTEGER,
  PRIMARY KEY (tenant_id, platform, name)
);
INSERT INTO hashtag_quota_new (tenant_id, platform, name, external_id, created_at, used_at) SELECT 'owner', platform, name, external_id, created_at, used_at FROM hashtag_quota;
DROP TABLE hashtag_quota;
ALTER TABLE hashtag_quota_new RENAME TO hashtag_quota;

CREATE TABLE social_posts_new (
  tenant_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  post_id TEXT NOT NULL,
  publication_id TEXT,
  permalink TEXT,
  title TEXT,
  thumbnail_url TEXT,
  published_at INTEGER,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, platform, post_id)
);
INSERT INTO social_posts_new (tenant_id, platform, post_id, publication_id, permalink, title, thumbnail_url, published_at, first_seen_at, last_seen_at) SELECT 'owner', platform, post_id, publication_id, permalink, title, thumbnail_url, published_at, first_seen_at, last_seen_at FROM social_posts;
DROP TABLE social_posts;
ALTER TABLE social_posts_new RENAME TO social_posts;
CREATE INDEX social_posts_publication ON social_posts(tenant_id, publication_id) WHERE publication_id IS NOT NULL;
CREATE INDEX social_posts_platform_published ON social_posts(tenant_id, platform, published_at DESC, post_id);

CREATE TABLE social_post_metrics_new (
  tenant_id TEXT NOT NULL,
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
  PRIMARY KEY (tenant_id, platform, post_id, bucket, source)
);
INSERT INTO social_post_metrics_new (tenant_id, platform, post_id, bucket, source, at, publication_id, reach, likes, comments, saved, shares, views, reactions, extra, error) SELECT 'owner', platform, post_id, bucket, source, at, publication_id, reach, likes, comments, saved, shares, views, reactions, extra, error FROM social_post_metrics;
DROP TABLE social_post_metrics;
ALTER TABLE social_post_metrics_new RENAME TO social_post_metrics;
CREATE INDEX social_post_metrics_publication ON social_post_metrics(tenant_id, publication_id, at) WHERE publication_id IS NOT NULL;
CREATE INDEX social_post_metrics_insights ON social_post_metrics(tenant_id, publication_id, at, post_id) WHERE source = 'insights_job';
CREATE INDEX social_post_metrics_analytics_at ON social_post_metrics(tenant_id, at) WHERE source = 'analytics';

CREATE TABLE studio_ideas_new (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  post_id TEXT NOT NULL,
  media_index INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  error TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
INSERT INTO studio_ideas_new (tenant_id, id, post_id, media_index, status, error, created_at) SELECT 'owner', id, post_id, media_index, status, error, created_at FROM studio_ideas;
DROP TABLE studio_ideas;
ALTER TABLE studio_ideas_new RENAME TO studio_ideas;
CREATE INDEX studio_ideas_created_at ON studio_ideas(tenant_id, created_at DESC, id);

CREATE TABLE studio_idea_slides_new (
  tenant_id TEXT NOT NULL,
  idea_id TEXT NOT NULL,
  media_index INTEGER NOT NULL,
  media_type TEXT NOT NULL,
  url TEXT,
  thumbnail_url TEXT,
  prompt_kind TEXT,
  prompt TEXT,
  scene_description TEXT,
  post_copy_draft TEXT,
  generated_at INTEGER,
  preset_id TEXT,
  PRIMARY KEY (tenant_id, idea_id, media_index)
);
INSERT INTO studio_idea_slides_new (tenant_id, idea_id, media_index, media_type, url, thumbnail_url, prompt_kind, prompt, scene_description, post_copy_draft, generated_at, preset_id) SELECT 'owner', idea_id, media_index, media_type, url, thumbnail_url, prompt_kind, prompt, scene_description, post_copy_draft, generated_at, preset_id FROM studio_idea_slides;
DROP TABLE studio_idea_slides;
ALTER TABLE studio_idea_slides_new RENAME TO studio_idea_slides;
CREATE INDEX studio_idea_slides_prompt_kind ON studio_idea_slides(tenant_id, prompt_kind) WHERE prompt_kind IS NOT NULL;

CREATE TABLE studio_idea_assets_new (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  candidate_id TEXT,
  file TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  media_index INTEGER,
  width INTEGER,
  height INTEGER,
  bytes INTEGER,
  status_at INTEGER,
  PRIMARY KEY (tenant_id, id)
);
INSERT INTO studio_idea_assets_new (tenant_id, id, candidate_id, file, status, created_at, media_index, width, height, bytes, status_at) SELECT 'owner', id, candidate_id, file, status, created_at, media_index, width, height, bytes, status_at FROM studio_idea_assets;
DROP TABLE studio_idea_assets;
ALTER TABLE studio_idea_assets_new RENAME TO studio_idea_assets;
CREATE INDEX studio_idea_assets_created_at ON studio_idea_assets(tenant_id, created_at DESC, id);
CREATE INDEX studio_idea_assets_candidate ON studio_idea_assets(tenant_id, candidate_id, created_at DESC, id);

CREATE TABLE studio_publications_new (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  hashtags TEXT NOT NULL DEFAULT '[]',
  alt_text TEXT NOT NULL DEFAULT '',
  location_id TEXT,
  collaborators TEXT NOT NULL DEFAULT '[]',
  mode TEXT NOT NULL DEFAULT 'schedule',
  format TEXT,
  status TEXT NOT NULL,
  scheduled_at INTEGER,
  published_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  platform_extra TEXT,
  version INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, id)
);
INSERT INTO studio_publications_new (tenant_id, id, caption, hashtags, alt_text, location_id, collaborators, mode, format, status, scheduled_at, published_at, created_at, updated_at, platform_extra, version) SELECT 'owner', id, caption, hashtags, alt_text, location_id, collaborators, mode, format, status, scheduled_at, published_at, created_at, updated_at, platform_extra, version FROM studio_publications;
DROP TABLE studio_publications;
ALTER TABLE studio_publications_new RENAME TO studio_publications;
CREATE INDEX studio_publications_created_at ON studio_publications(tenant_id, created_at DESC, id);
CREATE INDEX studio_publications_status_scheduled ON studio_publications(status, scheduled_at, tenant_id);
CREATE INDEX studio_publications_status_updated ON studio_publications(status, updated_at, tenant_id);
CREATE INDEX studio_publications_tenant_status_scheduled ON studio_publications(tenant_id, status, scheduled_at);
CREATE INDEX studio_publications_tenant_status_updated ON studio_publications(tenant_id, status, updated_at);

CREATE TABLE studio_publication_assets_new (
  tenant_id TEXT NOT NULL,
  publication_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  asset_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id, publication_id, position)
);
INSERT INTO studio_publication_assets_new (tenant_id, publication_id, position, asset_id) SELECT 'owner', publication_id, position, asset_id FROM studio_publication_assets;
DROP TABLE studio_publication_assets;
ALTER TABLE studio_publication_assets_new RENAME TO studio_publication_assets;
CREATE INDEX studio_publication_assets_asset ON studio_publication_assets(tenant_id, asset_id);

CREATE TABLE studio_publication_targets_new (
  tenant_id TEXT NOT NULL,
  publication_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  ok INTEGER,
  external_post_id TEXT,
  permalink TEXT,
  error TEXT,
  extra TEXT,
  PRIMARY KEY (tenant_id, publication_id, platform)
);
INSERT INTO studio_publication_targets_new (tenant_id, publication_id, platform, ok, external_post_id, permalink, error, extra) SELECT 'owner', publication_id, platform, ok, external_post_id, permalink, error, extra FROM studio_publication_targets;
DROP TABLE studio_publication_targets;
ALTER TABLE studio_publication_targets_new RENAME TO studio_publication_targets;

CREATE TABLE persona_media_new (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  file TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  is_reference INTEGER NOT NULL DEFAULT 0,
  width INTEGER,
  height INTEGER,
  bytes INTEGER,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
INSERT INTO persona_media_new (tenant_id, id, kind, file, note, is_reference, width, height, bytes, created_at) SELECT 'owner', id, kind, file, note, is_reference, width, height, bytes, created_at FROM persona_media;
DROP TABLE persona_media;
ALTER TABLE persona_media_new RENAME TO persona_media;
CREATE INDEX persona_media_created_at ON persona_media(tenant_id, created_at, id);

CREATE TABLE style_presets_new (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '',
  mood TEXT NOT NULL DEFAULT '',
  wardrobe TEXT NOT NULL DEFAULT '',
  setting TEXT NOT NULL DEFAULT '',
  camera TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
INSERT INTO style_presets_new (tenant_id, id, name, emoji, mood, wardrobe, setting, camera, created_at) SELECT 'owner', id, name, emoji, mood, wardrobe, setting, camera, created_at FROM style_presets;
DROP TABLE style_presets;
ALTER TABLE style_presets_new RENAME TO style_presets;
CREATE INDEX style_presets_created_at ON style_presets(tenant_id, created_at, id);

-- logs: tenant_id is NULL for platform lines (cron, sign-up, mail). A tenant only ever reads its own lines.
CREATE TABLE logs_new (
  tenant_id TEXT,
  at INTEGER NOT NULL,
  level TEXT NOT NULL,
  msg TEXT NOT NULL,
  data TEXT
);
INSERT INTO logs_new (tenant_id, at, level, msg, data) SELECT 'owner', at, level, msg, data FROM logs;
DROP TABLE logs;
ALTER TABLE logs_new RENAME TO logs;
CREATE INDEX logs_tenant_at ON logs(tenant_id, at);
CREATE INDEX logs_at ON logs(at);
