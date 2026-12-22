-- Migration number: 0025 	 2026-12-22T12:00:00.000Z
-- Integrations as plugins: each tenant's on/off switch per plugin (server/src/plugins/registry.ts). A plugin without a
-- row is on, so existing tenants keep every integration they use. Turning one off keeps its keys and linked account,
-- the app just stops using them.
CREATE TABLE tenant_integrations (
  tenant_id TEXT NOT NULL,
  plugin_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, plugin_id)
);
