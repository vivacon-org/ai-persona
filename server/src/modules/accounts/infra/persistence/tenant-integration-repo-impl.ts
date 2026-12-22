import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { FeatureChoices } from "@/modules/accounts/domain/valueobject/feature-choices";
import type { TenantIntegrationRepo } from "@/modules/accounts/domain/port/tenant-integration-repo";

export class TenantIntegrationRepoImpl implements TenantIntegrationRepo {
  constructor(private db: Database) {}

  async disabled(tenantId: string): Promise<string[]> {
    const rows = await this.db.all(
      "SELECT plugin_id FROM tenant_integrations WHERE tenant_id = ? AND enabled = 0 ORDER BY plugin_id",
      tenantId,
    );
    return rows.map((row) => String(row.plugin_id));
  }

  async setEnabled(tenantId: string, pluginId: string, enabled: boolean, now: number): Promise<void> {
    await this.db.batch([
      {
        sql: `INSERT INTO tenant_integrations (tenant_id, plugin_id, enabled, updated_at) VALUES (?, ?, ?, ?)
          ON CONFLICT (tenant_id, plugin_id) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at`,
        params: [tenantId, pluginId, enabled ? 1 : 0, now],
      },
      { sql: "UPDATE tenants SET keys_version = keys_version + 1 WHERE id = ?", params: [tenantId] },
    ]);
  }

  async choices(tenantId: string): Promise<FeatureChoices> {
    const rows = await this.db.all(
      "SELECT feature, plugin_id, used FROM tenant_feature_providers WHERE tenant_id = ? ORDER BY feature, plugin_id",
      tenantId,
    );
    const choices: Record<string, Record<string, boolean>> = {};
    for (const row of rows) (choices[String(row.feature)] ??= {})[String(row.plugin_id)] = row.used === 1;
    return choices;
  }

  async setChoice(
    tenantId: string,
    feature: string,
    choice: Readonly<Record<string, boolean>>,
    now: number,
  ): Promise<void> {
    await this.db.batch([
      {
        sql: "DELETE FROM tenant_feature_providers WHERE tenant_id = ? AND feature = ?",
        params: [tenantId, feature],
      },
      ...Object.entries(choice).map(([pluginId, used]) => ({
        sql: "INSERT INTO tenant_feature_providers (tenant_id, feature, plugin_id, used, updated_at) VALUES (?, ?, ?, ?, ?)",
        params: [tenantId, feature, pluginId, used ? 1 : 0, now],
      })),
      { sql: "UPDATE tenants SET keys_version = keys_version + 1 WHERE id = ?", params: [tenantId] },
    ]);
  }
}
