import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { CharacterMedia } from "@/modules/character/domain/entity/character-media";
import type { CharacterMediaRepo } from "@/modules/character/domain/port/character-media-repo";

const MEDIA_COLUMNS: string = "id, kind, file, note, is_reference, width, height, bytes, created_at";

export class CharacterMediaRepoImpl implements CharacterMediaRepo {
  constructor(
    private db: Database,
    private personaId: string,
  ) {}
  async list(): Promise<CharacterMedia[]> {
    return (
      await this.db.all(
        `SELECT ${MEDIA_COLUMNS} FROM character_media WHERE persona_id = ? ORDER BY created_at, id`,
        this.personaId,
      )
    ).map(toMedia);
  }
  async find(id: string): Promise<CharacterMedia | null> {
    const row: SqlRow | undefined = await this.db.get(
      `SELECT ${MEDIA_COLUMNS} FROM character_media WHERE persona_id = ? AND id = ?`,
      this.personaId,
      id,
    );
    return row ? toMedia(row) : null;
  }
  async save(media: CharacterMedia): Promise<void> {
    await this.db.run(
      `INSERT OR REPLACE INTO character_media (persona_id, id, kind, file, note, is_reference, width, height, bytes, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`,
      this.personaId,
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
    await this.db.run("DELETE FROM character_media WHERE persona_id = ? AND id = ?", this.personaId, id);
  }
}

const toMedia: (row: SqlRow) => CharacterMedia = (row: SqlRow): CharacterMedia => ({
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
