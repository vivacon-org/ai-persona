import type { WebhookAccountRepo } from "@/modules/accounts/domain/port/webhook-account-repo";
import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";

export class WebhookAccountRepoImpl implements WebhookAccountRepo {
  constructor(private db: Database) {}

  async personasOf(pluginId: string, accountId: string): Promise<string[]> {
    const rows: SqlRow[] = await this.db.all(
      "SELECT persona_id FROM webhook_accounts WHERE plugin_id = ? AND account_id = ? ORDER BY persona_id /* all personas */",
      pluginId,
      accountId,
    );
    return rows.map((row) => String(row.persona_id));
  }

  async replace(
    personaId: string,
    pluginId: string,
    accountIds: readonly string[],
    live: boolean,
    now: number,
  ): Promise<void> {
    await this.db.batch([
      { sql: "DELETE FROM webhook_accounts WHERE persona_id = ? AND plugin_id = ?", params: [personaId, pluginId] },
      ...accountIds.map((accountId) => ({
        sql: "INSERT INTO webhook_accounts (persona_id, plugin_id, account_id, live, updated_at) VALUES (?, ?, ?, ?, ?)",
        params: [personaId, pluginId, accountId, live ? 1 : 0, now],
      })),
    ]);
  }

  async live(personaId: string): Promise<boolean> {
    const row: SqlRow | undefined = await this.db.get(
      "SELECT 1 AS found FROM webhook_accounts WHERE persona_id = ? AND live = 1 LIMIT 1",
      personaId,
    );
    return row !== undefined && row !== null;
  }
}
