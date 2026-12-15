import type { Database } from "../../../shared/infra/persistence/sqlite";
import type { Publication } from "../../domain/entity/publication";
import type { PublicationRepo } from "../../domain/port/publication-repo";

export class SqlitePublicationRepo implements PublicationRepo {
  constructor(private db: Database) {}
  async find(id: string): Promise<Publication | null> {
    const row: import("../../../shared/infra/persistence/sqlite").SqlRow | undefined = await this.db.get(
      "SELECT data FROM publications WHERE id = ?",
      id,
    );
    return row ? (JSON.parse(row.data as string) as Publication) : null;
  }
  async list(): Promise<Publication[]> {
    return (await this.db.all("SELECT data FROM publications ORDER BY created_at DESC, id")).map(
      (row) => JSON.parse(row.data as string) as Publication,
    );
  }
  async save(publication: Publication): Promise<void> {
    await this.db.run(
      "INSERT OR REPLACE INTO publications VALUES (?,?,?,?)",
      publication.id,
      JSON.stringify(publication),
      publication.status,
      publication.createdAt,
    );
  }
  async saveIfUnchanged(previous: Publication, next: Publication): Promise<boolean> {
    const row: import("../../../shared/infra/persistence/sqlite").SqlRow | undefined = await this.db.get(
      "UPDATE publications SET data = ?, status = ? WHERE id = ? AND data = ? RETURNING id",
      JSON.stringify(next),
      next.status,
      previous.id,
      JSON.stringify(previous),
    );
    return Boolean(row);
  }
  async remove(id: string): Promise<void> {
    await this.db.run("DELETE FROM publications WHERE id = ?", id);
  }
}
