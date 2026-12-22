-- Migration number: 0027 	 2026-12-23T12:00:00.000Z
-- Which provider a tenant chose for each part of the app. No rows for a feature: the app decides by itself.
-- One provider does the work (text-ai, image-ai, trends): the chosen one has used = 1.
-- Several do (publish, analytics, inbox): the ones left out have used = 0, so a provider added later takes part.
CREATE TABLE tenant_feature_providers (
  tenant_id TEXT NOT NULL,
  feature TEXT NOT NULL,
  plugin_id TEXT NOT NULL,
  used INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, feature, plugin_id)
);
