import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import { PublicationStatus } from "@/modules/publishing/domain/valueobject/publication-status";

/**
 * The one cross-tenant read of publishing data: which tenants have a scheduled post due, or a post stuck in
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
}
