import type { BrowserLink } from "@/modules/browser/domain/entity/browser-link";
import type { BrowserLinkRepo } from "@/modules/browser/domain/port/browser-link-repo";
import { sha256 } from "@/modules/shared/infra/config/secrets";
import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import { textOrNull } from "@/modules/shared/infra/persistence/sql-helpers";

/** Keys are random and long, so a plain hash is enough: a leaked database holds none that works. */
export class BrowserLinkRepoImpl implements BrowserLinkRepo {
  constructor(
    private db: Database,
    private personaId: string,
  ) {}

  async find(): Promise<BrowserLink | null> {
    const row: SqlRow | undefined = await this.db.get(
      "SELECT seen_at, paused FROM browser_links WHERE persona_id = ?",
      this.personaId,
    );
    return row ? { seenAt: Number(row.seen_at), paused: textOrNull(row.paused) } : null;
  }

  async replace(key: string, now: number): Promise<void> {
    await this.db.run(
      `INSERT INTO browser_links (persona_id, key_hash, seen_at, paused, created_at) VALUES (?, ?, 0, NULL, ?)
       ON CONFLICT (persona_id) DO UPDATE SET key_hash = excluded.key_hash, seen_at = 0, paused = NULL,
         created_at = excluded.created_at`,
      this.personaId,
      await sha256(key),
      now,
    );
  }

  async remove(): Promise<void> {
    await this.db.run("DELETE FROM browser_links WHERE persona_id = ?", this.personaId);
  }

  async seen(now: number): Promise<void> {
    await this.db.run("UPDATE browser_links SET seen_at = ? WHERE persona_id = ?", now, this.personaId);
  }

  async pause(reason: string | null): Promise<void> {
    await this.db.run("UPDATE browser_links SET paused = ? WHERE persona_id = ?", reason, this.personaId);
  }
}
