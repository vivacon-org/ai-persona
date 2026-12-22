import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { FeatureChoices } from "@/modules/accounts/domain/valueobject/feature-choices";
import type { PersonaIntegrationRepo } from "@/modules/accounts/domain/port/persona-integration-repo";

export class PersonaIntegrationRepoImpl implements PersonaIntegrationRepo {
  constructor(private db: Database) {}

  async disabled(personaId: string): Promise<string[]> {
    const rows = await this.db.all(
      "SELECT plugin_id FROM persona_integrations WHERE persona_id = ? AND enabled = 0 ORDER BY plugin_id",
      personaId,
    );
    return rows.map((row) => String(row.plugin_id));
  }

  async setEnabled(personaId: string, pluginId: string, enabled: boolean, now: number): Promise<void> {
    await this.db.batch([
      {
        sql: `INSERT INTO persona_integrations (persona_id, plugin_id, enabled, updated_at) VALUES (?, ?, ?, ?)
          ON CONFLICT (persona_id, plugin_id) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at`,
        params: [personaId, pluginId, enabled ? 1 : 0, now],
      },
      { sql: "UPDATE personas SET keys_version = keys_version + 1 WHERE id = ?", params: [personaId] },
    ]);
  }

  async choices(personaId: string): Promise<FeatureChoices> {
    const rows = await this.db.all(
      "SELECT feature, plugin_id, used FROM persona_feature_providers WHERE persona_id = ? ORDER BY feature, plugin_id",
      personaId,
    );
    const choices: Record<string, Record<string, boolean>> = {};
    for (const row of rows) (choices[String(row.feature)] ??= {})[String(row.plugin_id)] = row.used === 1;
    return choices;
  }

  async setChoice(
    personaId: string,
    feature: string,
    choice: Readonly<Record<string, boolean>>,
    now: number,
  ): Promise<void> {
    await this.db.batch([
      {
        sql: "DELETE FROM persona_feature_providers WHERE persona_id = ? AND feature = ?",
        params: [personaId, feature],
      },
      ...Object.entries(choice).map(([pluginId, used]) => ({
        sql: "INSERT INTO persona_feature_providers (persona_id, feature, plugin_id, used, updated_at) VALUES (?, ?, ?, ?, ?)",
        params: [personaId, feature, pluginId, used ? 1 : 0, now],
      })),
      { sql: "UPDATE personas SET keys_version = keys_version + 1 WHERE id = ?", params: [personaId] },
    ]);
  }
}
