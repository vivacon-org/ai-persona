import { sha256 } from "@/modules/shared/infra/config/secrets";
import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";

/** Finds whose key the extension sent, before any persona is known. */
export class BrowserKeyFinder {
  constructor(private db: Database) {}

  async personaOf(key: string): Promise<string | null> {
    const row: SqlRow | undefined = await this.db.get(
      "SELECT persona_id FROM browser_links WHERE key_hash = ? /* all personas */",
      await sha256(key),
    );
    return row ? String(row.persona_id) : null;
  }
}
