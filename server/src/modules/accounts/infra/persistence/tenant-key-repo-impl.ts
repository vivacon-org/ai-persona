import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { TenantKeyRepo } from "@/modules/accounts/domain/port/tenant-key-repo";

export class TenantKeyRepoImpl implements TenantKeyRepo {
  constructor(private db: Database) {}
  async list(tenantId: string): Promise<Record<string, string>> {
    const rows = await this.db.all("SELECT name, value FROM tenant_keys WHERE tenant_id = ? ORDER BY name", tenantId);
    return Object.fromEntries(rows.map((row) => [String(row.name), String(row.value)]));
  }
  async set(tenantId: string, name: string, encrypted: string, now: number): Promise<void> {
    await this.db.batch([
      {
        sql: `INSERT INTO tenant_keys (tenant_id, name, value, updated_at) VALUES (?, ?, ?, ?)
          ON CONFLICT (tenant_id, name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        params: [tenantId, name, encrypted, now],
      },
      { sql: "UPDATE tenants SET keys_version = keys_version + 1 WHERE id = ?", params: [tenantId] },
    ]);
  }
  async update(tenantId: string, changes: Record<string, string | null>, now: number): Promise<void> {
    await this.db.batch([
      ...Object.entries(changes).map(([name, encrypted]) =>
        encrypted === null
          ? { sql: "DELETE FROM tenant_keys WHERE tenant_id = ? AND name = ?", params: [tenantId, name] }
          : {
              sql: `INSERT INTO tenant_keys (tenant_id, name, value, updated_at) VALUES (?, ?, ?, ?)
                ON CONFLICT (tenant_id, name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
              params: [tenantId, name, encrypted, now],
            },
      ),
      { sql: "UPDATE tenants SET keys_version = keys_version + 1 WHERE id = ?", params: [tenantId] },
    ]);
  }
  async remove(tenantId: string, name: string): Promise<void> {
    await this.db.batch([
      { sql: "DELETE FROM tenant_keys WHERE tenant_id = ? AND name = ?", params: [tenantId, name] },
      { sql: "UPDATE tenants SET keys_version = keys_version + 1 WHERE id = ?", params: [tenantId] },
    ]);
  }
}
