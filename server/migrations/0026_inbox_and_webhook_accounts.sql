-- Migration number: 0026 	 2026-12-23T09:00:00.000Z
-- Inbox: comments and mentions from every connected social account in one list, with the AI draft and the reply.
-- id is "<platform>:<the provider's id>", so a webhook sent twice, or a comment both pushed and fetched, is one row.
CREATE TABLE inbox_items (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  platform TEXT NOT NULL,
  kind TEXT NOT NULL,
  external_id TEXT NOT NULL,
  parent_id TEXT,
  post_id TEXT,
  permalink TEXT,
  author TEXT,
  text TEXT NOT NULL DEFAULT '',
  intent TEXT NOT NULL,
  status TEXT NOT NULL,
  draft TEXT,
  reply_text TEXT,
  reply_id TEXT,
  error TEXT,
  received_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX inbox_items_status ON inbox_items(tenant_id, status, received_at DESC, id);
CREATE INDEX inbox_items_reply ON inbox_items(tenant_id, reply_id) WHERE reply_id IS NOT NULL;
CREATE INDEX inbox_items_received ON inbox_items(tenant_id, received_at);

-- Which tenants a provider's webhook event is for. Only accounts proven by an OAuth link are listed here (never an id
-- a customer typed), so nobody can receive the comments of an account that is not theirs.
CREATE TABLE webhook_accounts (
  tenant_id TEXT NOT NULL,
  plugin_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  live INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, plugin_id, account_id)
);
CREATE INDEX webhook_accounts_account ON webhook_accounts(plugin_id, account_id, tenant_id);
