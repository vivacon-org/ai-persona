import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import { PublicationStatus } from "@/modules/publishing/domain/valueobject/publication-status";

/**
 * What the platform reads of publishing data, outside a tenant's container. Mostly one cross-tenant read: which tenants have a scheduled post due, or a post stuck in
 * "publishing", so the every-minute cron only builds those tenants. Global indexes
 * studio_publications_status_scheduled / _status_updated (status, time, tenant_id) answer it from the index alone.
 */
export class PublicationScheduleImpl {
  constructor(private db: Database) {}
  async tenantsDueOrStale(now: number, updatedBefore: number): Promise<string[]> {
    const rows: SqlRow[] = await this.db.all(
      `SELECT tenant_id FROM studio_publications /* all tenants */ WHERE status = ? AND scheduled_at <= ?
       UNION
       SELECT tenant_id FROM studio_publications /* all tenants */ WHERE status = ? AND updated_at < ?
       ORDER BY tenant_id`,
      PublicationStatus.SCHEDULED,
      now,
      PublicationStatus.PUBLISHING,
      updatedBefore,
    );
    return rows.map((row) => String(row.tenant_id));
  }

  /** One tenant's posts that are waiting to go out, and that are going out right now. */
  async pendingOf(tenantId: string): Promise<{ scheduled: number; publishing: number }> {
    const rows: SqlRow[] = await this.db.all(
      "SELECT status, COUNT(*) AS n FROM studio_publications WHERE tenant_id = ? AND status IN (?, ?) GROUP BY status",
      tenantId,
      PublicationStatus.SCHEDULED,
      PublicationStatus.PUBLISHING,
    );
    const count = (status: PublicationStatus): number => Number(rows.find((row) => row.status === status)?.n ?? 0);
    return { scheduled: count(PublicationStatus.SCHEDULED), publishing: count(PublicationStatus.PUBLISHING) };
  }
}
