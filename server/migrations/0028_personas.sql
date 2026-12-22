-- Migration number: 0028 	 2026-12-23T18:00:00.000Z
-- One login, several personas: each persona is a tenant (its own data, media, connections and keys), and tenants.user_id
-- says whose it is. users.tenant_id stays: the persona that login opens (the last one used).
ALTER TABLE tenants ADD COLUMN user_id TEXT;
UPDATE tenants SET user_id = (SELECT id FROM users WHERE users.tenant_id = tenants.id ORDER BY created_at, id LIMIT 1);
CREATE INDEX tenants_user ON tenants(user_id, created_at, id);
