import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { Source, SourceKind } from "@/modules/trends/domain/entity/source";
import type { SourceRepo } from "@/modules/trends/domain/port/source-repo";

const SOURCE_COLUMNS: string = "id, kind, name, active, added_at, last_fetched_at, last_error, next_cursor";

export class SourceRepoImpl implements SourceRepo {
  constructor(
    private db: Database,
    private tenantId: string,
  ) {}
  async list(): Promise<Source[]> {
    return (
      await this.db.all(
        `SELECT ${SOURCE_COLUMNS} FROM trend_sources WHERE tenant_id = ? ORDER BY kind, name, id`,
        this.tenantId,
      )
    ).map(toSource);
  }
  async find(id: string): Promise<Source | null> {
    const row: SqlRow | undefined = await this.db.get(
      `SELECT ${SOURCE_COLUMNS} FROM trend_sources WHERE tenant_id = ? AND id = ?`,
      this.tenantId,
      id,
    );
    return row ? toSource(row) : null;
  }
  async save(source: Source): Promise<void> {
    await this.db.run(
      `INSERT INTO trend_sources (tenant_id, id, kind, name, active, added_at, last_fetched_at, last_error, next_cursor)
        VALUES (?,?,?,?,?,?,?,?,?)
        ON CONFLICT(tenant_id, id) DO UPDATE SET active=excluded.active, last_fetched_at=excluded.last_fetched_at,
        last_error=excluded.last_error, next_cursor=excluded.next_cursor`,
      this.tenantId,
      source.id,
      source.kind,
      source.name,
      source.active ? 1 : 0,
      source.addedAt,
      source.lastFetchedAt,
      source.lastError,
      source.nextCursor ?? null,
    );
  }
  async remove(id: string): Promise<void> {
    await this.db.run("DELETE FROM trend_sources WHERE tenant_id = ? AND id = ?", this.tenantId, id);
  }
  async clearCursors(): Promise<void> {
    await this.db.run(
      "UPDATE trend_sources SET next_cursor = NULL WHERE tenant_id = ? AND next_cursor IS NOT NULL",
      this.tenantId,
    );
  }
}

const toSource: (row: SqlRow) => Source = (row: SqlRow): Source => ({
  id: row.id as string,
  kind: row.kind as SourceKind,
  name: row.name as string,
  active: Boolean(row.active),
  addedAt: row.added_at as number,
  lastFetchedAt: (row.last_fetched_at as number | null) ?? null,
  lastError: (row.last_error as string | null) ?? null,
  nextCursor: (row.next_cursor as string | null) ?? null,
});
