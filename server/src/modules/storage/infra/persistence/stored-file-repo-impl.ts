import type { Database, SqlRow, SqlValue } from "@/modules/shared/infra/persistence/model/database";
import type { StoredFileRepo } from "@/modules/storage/domain/port/stored-file-repo";
import type { StoredFile } from "@/modules/storage/domain/valueobject/stored-file";

/** Bytes of all personas of this persona's account. Two parameters: the persona id, twice. */
const ACCOUNT_BYTES = `SELECT COALESCE(SUM(f.bytes), 0) FROM media_files f
  WHERE f.persona_id IN (SELECT ? UNION SELECT id FROM personas WHERE user_id = (SELECT user_id FROM personas WHERE id = ?))`;

const SELECT_FILES = `SELECT f.file, f.bytes, f.created_at, a.status, m.is_reference,
    (SELECT MIN(CASE WHEN p.status = 'published' THEN 1 ELSE 0 END)
     FROM studio_publication_assets pa JOIN studio_publications p ON p.persona_id = pa.persona_id AND p.id = pa.publication_id
     WHERE pa.persona_id = f.persona_id AND pa.asset_id = a.id) AS all_published
  FROM media_files f
  LEFT JOIN studio_idea_assets a ON a.persona_id = f.persona_id AND a.file = f.file
  LEFT JOIN character_media m ON m.persona_id = f.persona_id AND m.file = f.file
  WHERE f.persona_id = ?`;

const marks = (values: readonly unknown[]): string => values.map(() => "?").join(", ");

export class StoredFileRepoImpl implements StoredFileRepo {
  constructor(
    private db: Database,
    private personaId: string,
  ) {}

  async reserve(file: string, bytes: number, limitBytes: number, now: number): Promise<boolean> {
    const row: SqlRow | undefined = await this.db.get(
      `INSERT INTO media_files (persona_id, file, bytes, created_at)
       SELECT ?, ?, ?, ? WHERE (${ACCOUNT_BYTES} AND NOT (f.persona_id = ? AND f.file = ?)) + ? <= ?
       ON CONFLICT (persona_id, file) DO UPDATE SET bytes = excluded.bytes, created_at = excluded.created_at
       RETURNING file`,
      this.personaId,
      file,
      bytes,
      now,
      this.personaId,
      this.personaId,
      this.personaId,
      file,
      bytes,
      limitBytes,
    );
    return Boolean(row);
  }

  async forget(file: string): Promise<void> {
    await this.db.run("DELETE FROM media_files WHERE persona_id = ? AND file = ?", this.personaId, file);
  }

  async usage(): Promise<{ accountBytes: number; personaBytes: number }> {
    const row: SqlRow | undefined = await this.db.get(
      `SELECT (${ACCOUNT_BYTES}) AS account_bytes,
         (SELECT COALESCE(SUM(bytes), 0) FROM media_files WHERE persona_id = ?) AS persona_bytes`,
      this.personaId,
      this.personaId,
      this.personaId,
    );
    return { accountBytes: Number(row?.account_bytes ?? 0), personaBytes: Number(row?.persona_bytes ?? 0) };
  }

  async list(after: { bytes: number; file: string } | null, limit: number): Promise<StoredFile[]> {
    const params: SqlValue[] = after ? [this.personaId, after.bytes, after.file, limit] : [this.personaId, limit];
    const rows: SqlRow[] = await this.db.all(
      `${SELECT_FILES} ${after ? "AND (f.bytes, f.file) < (?, ?)" : ""} ORDER BY f.bytes DESC, f.file DESC LIMIT ?`,
      ...params,
    );
    return rows.map(toStoredFile);
  }

  async findMany(files: readonly string[]): Promise<StoredFile[]> {
    const rows: SqlRow[] = await this.db.all(
      `${SELECT_FILES} AND f.file IN (${marks(files)}) ORDER BY f.file`,
      this.personaId,
      ...files,
    );
    return rows.map(toStoredFile);
  }

  async olderThan(folder: string, before: number, limit: number): Promise<string[]> {
    const rows: SqlRow[] = await this.db.all(
      `SELECT file FROM media_files WHERE persona_id = ? AND file >= ? AND file < ? AND created_at < ?
       ORDER BY created_at, file LIMIT ?`,
      this.personaId,
      `${folder}/`,
      `${folder}0`, // "0" is the character after "/"
      before,
      limit,
    );
    return rows.map((row) => String(row.file));
  }

  async removeMany(files: readonly string[]): Promise<void> {
    await this.db.batch(
      ["studio_idea_assets", "character_media", "media_files"].flatMap((table) =>
        files.map((file) => ({
          sql: `DELETE FROM ${table} WHERE persona_id = ? AND file = ?`,
          params: [this.personaId, file],
        })),
      ),
    );
  }
}

const toStoredFile = (row: SqlRow): StoredFile => ({
  file: String(row.file),
  bytes: Number(row.bytes),
  createdAt: Number(row.created_at),
  source: row.status != null ? "studio" : row.is_reference != null ? "gallery" : "temporary",
  discarded: row.status === "discarded",
  reference: Number(row.is_reference ?? 0) === 1,
  post: row.all_published == null ? null : Number(row.all_published) === 1 ? "published" : "waiting",
});
