-- Migration number: 0030 	 2026-12-23T20:00:00.000Z
-- One word for one thing: what was called a tenant is a persona everywhere, as users see it. The persona's character
-- (look, gallery) had that word before: its table becomes character_media. Only names change, no row is rewritten.
ALTER TABLE persona_media RENAME TO character_media;
ALTER TABLE tenants RENAME TO personas;
ALTER TABLE tenant_keys RENAME TO persona_keys;
ALTER TABLE tenant_integrations RENAME TO persona_integrations;
ALTER TABLE tenant_feature_providers RENAME TO persona_feature_providers;
ALTER TABLE deleted_tenants RENAME TO deleted_personas;

ALTER TABLE api_calls RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE hashtag_quota RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE inbox_items RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE logs RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE character_media RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE settings RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE social_post_metrics RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE social_posts RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE studio_idea_assets RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE studio_idea_slides RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE studio_ideas RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE studio_publication_assets RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE studio_publication_targets RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE studio_publications RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE style_presets RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE persona_feature_providers RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE persona_integrations RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE persona_keys RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE trend_post_snapshots RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE trend_posts RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE trend_source_stats RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE trend_sources RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE webhook_accounts RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE sessions RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE users RENAME COLUMN tenant_id TO persona_id;
ALTER TABLE deleted_personas RENAME COLUMN tenant_id TO persona_id;

-- Indexes follow the columns by themselves. Only those with the old word in their name are made again.
DROP INDEX persona_media_created_at;
CREATE INDEX character_media_created_at ON character_media(persona_id, created_at, id);
DROP INDEX tenants_user;
CREATE INDEX personas_user ON personas(user_id, created_at, id);
DROP INDEX users_tenant;
CREATE INDEX users_persona ON users(persona_id, id);
DROP INDEX logs_tenant_at;
CREATE INDEX logs_persona_at ON logs(persona_id, at);
DROP INDEX studio_publications_tenant_status_scheduled;
CREATE INDEX studio_publications_persona_status_scheduled ON studio_publications(persona_id, status, scheduled_at);
DROP INDEX studio_publications_tenant_status_updated;
CREATE INDEX studio_publications_persona_status_updated ON studio_publications(persona_id, status, updated_at);
