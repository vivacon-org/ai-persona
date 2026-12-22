import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import { PublicationStatus } from "@/modules/publishing/domain/valueobject/publication-status";

/**
 * What the platform reads of publishing data, outside a persona's container. Mostly one cross-persona read: which
 * personas have a scheduled post due, or a post stuck in "publishing", so the every-minute cron only builds those personas. Global indexes
 * studio_publications_status_scheduled / _status_updated (status, time, persona_id) answer it from the index alone.
 */
export class PublicationScheduleImpl {
  constructor(private db: Database) {}
  async personasDueOrStale(now: number, updatedBefore: number): Promise<string[]> {
    const rows: SqlRow[] = await this.db.all(
      `SELECT persona_id FROM studio_publications /* all personas */ WHERE status = ? AND scheduled_at <= ?
       UNION
       SELECT persona_id FROM studio_publications /* all personas */ WHERE status = ? AND updated_at < ?
       ORDER BY persona_id`,
      PublicationStatus.SCHEDULED,
      now,
      PublicationStatus.PUBLISHING,
      updatedBefore,
    );
    return rows.map((row) => String(row.persona_id));
  }

  /** One persona's posts that are waiting to go out, and that are going out right now. */
  async pendingOf(personaId: string): Promise<{ scheduled: number; publishing: number }> {
    const rows: SqlRow[] = await this.db.all(
      "SELECT status, COUNT(*) AS n FROM studio_publications WHERE persona_id = ? AND status IN (?, ?) GROUP BY status",
      personaId,
      PublicationStatus.SCHEDULED,
      PublicationStatus.PUBLISHING,
    );
    const count = (status: PublicationStatus): number => Number(rows.find((row) => row.status === status)?.n ?? 0);
    return { scheduled: count(PublicationStatus.SCHEDULED), publishing: count(PublicationStatus.PUBLISHING) };
  }
}
