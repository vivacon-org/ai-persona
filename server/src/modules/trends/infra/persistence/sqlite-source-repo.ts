import type { Database, SqlRow } from "../../../shared/infra/persistence/model/database";
import type { Source, SourceKind } from "../../domain/entity/source";
import type { SourceRepo } from "../../domain/port/source-repo";

export class SqliteSourceRepo implements SourceRepo {
  constructor(private db: Database) {}
  async list(): Promise<Source[]> {
    return (await this.db.all("SELECT * FROM sources ORDER BY kind, name")).map(toSource);
  }
  async find(id: string): Promise<Source | null> {
    const row: SqlRow | undefined = await this.db.get("SELECT * FROM sources WHERE id = ?", id);
    return row ? toSource(row) : null;
  }
  async save(source: Source): Promise<void> {
    await this.db.run(
      `INSERT INTO sources (id, kind, name, active, added_at, last_fetched_at, last_error, next_cursor) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET active=excluded.active, last_fetched_at=excluded.last_fetched_at, last_error=excluded.last_error,
        next_cursor=excluded.next_cursor`,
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
    await this.db.run("DELETE FROM sources WHERE id = ?", id);
  }
  async clearCursors(): Promise<void> {
    await this.db.run("UPDATE sources SET next_cursor = NULL WHERE next_cursor IS NOT NULL");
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
