import type { Sql, SqlRow } from "../../../shared/infra/persistence/sqlite";
import type { Source, SourceKind } from "../../domain/entity/source";
import type { SourceRepo } from "../../domain/port/source-repo";

export class SqliteSourceRepo implements SourceRepo {
  constructor(private db: Sql) {}
  async list(): Promise<Source[]> {
    return (await this.db.all("SELECT * FROM sources ORDER BY kind, name")).map(toSource);
  }
  async find(id: string): Promise<Source | null> {
    const r = await this.db.get("SELECT * FROM sources WHERE id = ?", id);
    return r ? toSource(r) : null;
  }
  async save(s: Source): Promise<void> {
    await this.db.run(`INSERT INTO sources (id, kind, name, active, added_at, last_fetched_at, last_error, next_cursor) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET active=excluded.active, last_fetched_at=excluded.last_fetched_at, last_error=excluded.last_error,
        next_cursor=excluded.next_cursor`, s.id, s.kind, s.name, s.active ? 1 : 0, s.addedAt, s.lastFetchedAt, s.lastError, s.nextCursor ?? null);
  }
  async remove(id: string): Promise<void> {
    await this.db.run("DELETE FROM sources WHERE id = ?", id);
  }
  async clearCursors(): Promise<void> {
    await this.db.run("UPDATE sources SET next_cursor = NULL WHERE next_cursor IS NOT NULL");
  }
}

const toSource = (r: SqlRow): Source => ({
  id: r.id as string,
  kind: r.kind as SourceKind,
  name: r.name as string,
  active: Boolean(r.active),
  addedAt: r.added_at as number,
  lastFetchedAt: (r.last_fetched_at as number | null) ?? null,
  lastError: (r.last_error as string | null) ?? null,
  nextCursor: (r.next_cursor as string | null) ?? null,
});
