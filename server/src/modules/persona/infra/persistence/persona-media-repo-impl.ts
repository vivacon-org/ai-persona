import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { PersonaMedia } from "@/modules/persona/domain/entity/persona-media";
import type { PersonaMediaRepo } from "@/modules/persona/domain/port/persona-media-repo";

export class PersonaMediaRepoImpl implements PersonaMediaRepo {
  constructor(private db: Database) {}
  async list(): Promise<PersonaMedia[]> {
    return (await this.db.all("SELECT * FROM persona_media ORDER BY created_at, id")).map(toMedia);
  }
  async find(id: string): Promise<PersonaMedia | null> {
    const row: SqlRow | undefined = await this.db.get("SELECT * FROM persona_media WHERE id = ?", id);
    return row ? toMedia(row) : null;
  }
  async save(media: PersonaMedia): Promise<void> {
    await this.db.run(
      `INSERT OR REPLACE INTO persona_media (id, kind, file, note, is_reference, width, height, bytes, created_at)
      VALUES (?,?,?,?,?,?,?,?,?)`,
      media.id,
      media.kind,
      media.file,
      media.note,
      media.reference ? 1 : 0,
      media.width,
      media.height,
      media.bytes,
      media.createdAt,
    );
  }
  async remove(id: string): Promise<void> {
    await this.db.run("DELETE FROM persona_media WHERE id = ?", id);
  }
}

const toMedia: (row: SqlRow) => PersonaMedia = (row: SqlRow): PersonaMedia => ({
  id: row.id as string,
  kind: row.kind === "video" ? "video" : "image",
  file: row.file as string,
  note: (row.note as string | null) ?? "",
  reference: Number(row.is_reference) === 1,
  width: (row.width as number | null) ?? null,
  height: (row.height as number | null) ?? null,
  bytes: (row.bytes as number | null) ?? null,
  createdAt: row.created_at as number,
});
