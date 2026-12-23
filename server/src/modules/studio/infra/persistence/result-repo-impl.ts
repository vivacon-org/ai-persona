import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import { placeholders } from "@/modules/shared/infra/persistence/sql-helpers";
import type { FlowResult } from "@/modules/studio/domain/entity/flow-result";
import type { ResultRepo } from "@/modules/studio/domain/port/result-repo";
import type { ResultStatus } from "@/modules/studio/domain/valueobject/result-status";

const ASSET_COLUMNS: string =
  "id, candidate_id, file, status, created_at, media_index, width, height, bytes, status_at";

export class ResultRepoImpl implements ResultRepo {
  constructor(
    private db: Database,
    private personaId: string,
  ) {}
  async find(id: string): Promise<FlowResult | null> {
    const row: SqlRow | undefined = await this.db.get(
      `SELECT ${ASSET_COLUMNS} FROM studio_idea_assets WHERE persona_id = ? AND id = ?`,
      this.personaId,
      id,
    );
    return row ? toResult(row) : null;
  }
  async findMany(ids: string[]): Promise<Map<string, FlowResult>> {
    const out: Map<string, FlowResult> = new Map<string, FlowResult>();
    const unique: string[] = [...new Set(ids)].filter(Boolean);
    for (let i: number = 0; i < unique.length; i += 900) {
      const chunk: string[] = unique.slice(i, i + 900);
      const rows: SqlRow[] = await this.db.all(
        `SELECT ${ASSET_COLUMNS} FROM studio_idea_assets WHERE persona_id = ? AND id IN (${placeholders(chunk.length)})`,
        this.personaId,
        ...chunk,
      );
      for (const row of rows) out.set(row.id as string, toResult(row));
    }
    return out;
  }
  async list(): Promise<FlowResult[]> {
    return (
      await this.db.all(
        `SELECT ${ASSET_COLUMNS} FROM studio_idea_assets WHERE persona_id = ? ORDER BY created_at DESC, id`,
        this.personaId,
      )
    ).map(toResult);
  }
  async listByCandidates(candidateIds: string[]): Promise<FlowResult[]> {
    const unique: string[] = [...new Set(candidateIds)].filter(Boolean);
    const out: FlowResult[] = [];
    for (let i: number = 0; i < unique.length; i += 900) {
      const chunk: string[] = unique.slice(i, i + 900);
      const rows: SqlRow[] = await this.db.all(
        `SELECT ${ASSET_COLUMNS} FROM studio_idea_assets WHERE persona_id = ? AND candidate_id IN (${placeholders(chunk.length)})
        ORDER BY created_at DESC, id`,
        this.personaId,
        ...chunk,
      );
      out.push(...rows.map(toResult));
    }
    // Chunks are each sorted; restore one global order (created_at DESC, then id).
    return unique.length > 900
      ? out.sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      : out;
  }
  async replaceFile(id: string, expectedFile: string, file: string, bytes: number): Promise<boolean> {
    const [changed] = await this.db.batch([
      {
        sql: "UPDATE studio_idea_assets SET file = ?, bytes = ? WHERE persona_id = ? AND id = ? AND file = ? AND status <> 'discarded'",
        params: [file, bytes, this.personaId, id, expectedFile],
      },
    ]);
    return changed === 1;
  }
  async save(result: FlowResult): Promise<void> {
    await this.db.run(
      `INSERT OR REPLACE INTO studio_idea_assets (persona_id, id, candidate_id, file, status, created_at, media_index, width, height, bytes, status_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      this.personaId,
      result.id,
      result.candidateId,
      result.file,
      result.status,
      result.createdAt,
      result.mediaIndex,
      result.width ?? null,
      result.height ?? null,
      result.bytes ?? null,
      result.statusAt ?? null,
    );
  }
  async remove(id: string): Promise<void> {
    await this.db.run("DELETE FROM studio_idea_assets WHERE persona_id = ? AND id = ?", this.personaId, id);
  }
  async removeMany(ids: string[]): Promise<void> {
    const unique: string[] = [...new Set(ids)].filter(Boolean);
    for (let i: number = 0; i < unique.length; i += 900) {
      const chunk: string[] = unique.slice(i, i + 900);
      await this.db.run(
        `DELETE FROM studio_idea_assets WHERE persona_id = ? AND id IN (${placeholders(chunk.length)})`,
        this.personaId,
        ...chunk,
      );
    }
  }
}

const toResult: (row: SqlRow) => FlowResult = (row: SqlRow): FlowResult => ({
  id: row.id as string,
  candidateId: (row.candidate_id as string | null) ?? null,
  mediaIndex: (row.media_index as number | null) ?? null,
  file: row.file as string,
  status: row.status as `${ResultStatus}`,
  createdAt: row.created_at as number,
  width: (row.width as number | null) ?? null,
  height: (row.height as number | null) ?? null,
  bytes: (row.bytes as number | null) ?? null,
  statusAt: (row.status_at as number | null) ?? null,
});
