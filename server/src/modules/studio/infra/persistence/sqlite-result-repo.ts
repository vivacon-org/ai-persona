import { placeholders, type Sql, type SqlRow } from "../../../shared/infra/persistence/sqlite";
import type { FlowResult } from "../../domain/entity/flow-result";
import type { ResultRepo } from "../../domain/port/result-repo";
import type { ResultStatus } from "../../domain/valueobject/result-status";

export class SqliteResultRepo implements ResultRepo {
  constructor(private db: Sql) {}
  async find(id: string): Promise<FlowResult | null> {
    const r = await this.db.get("SELECT * FROM results WHERE id = ?", id);
    return r ? toResult(r) : null;
  }
  async findMany(ids: string[]): Promise<Map<string, FlowResult>> {
    const out = new Map<string, FlowResult>();
    const unique = [...new Set(ids)].filter(Boolean);
    for (let i = 0; i < unique.length; i += 900) {
      const chunk = unique.slice(i, i + 900);
      const rows = await this.db.all(`SELECT * FROM results WHERE id IN (${placeholders(chunk.length)})`, ...chunk);
      for (const r of rows) out.set(r.id as string, toResult(r));
    }
    return out;
  }
  async list(): Promise<FlowResult[]> {
    return (await this.db.all("SELECT * FROM results ORDER BY created_at DESC, id")).map(toResult);
  }
  async save(r: FlowResult): Promise<void> {
    await this.db.run(`INSERT OR REPLACE INTO results (id, candidate_id, file, status, created_at, media_index, width, height, bytes, status_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, r.id, r.candidateId, r.file, r.status, r.createdAt, r.mediaIndex, r.width ?? null, r.height ?? null, r.bytes ?? null, r.statusAt ?? null);
  }
  async remove(id: string): Promise<void> {
    await this.db.run("DELETE FROM results WHERE id = ?", id);
  }
  async removeMany(ids: string[]): Promise<void> {
    const unique = [...new Set(ids)].filter(Boolean);
    for (let i = 0; i < unique.length; i += 900) {
      const chunk = unique.slice(i, i + 900);
      await this.db.run(`DELETE FROM results WHERE id IN (${placeholders(chunk.length)})`, ...chunk);
    }
  }
}

const toResult = (r: SqlRow): FlowResult => ({
  id: r.id as string,
  candidateId: r.candidate_id as string,
  mediaIndex: (r.media_index as number | null) ?? null,
  file: r.file as string,
  status: r.status as `${ResultStatus}`,
  createdAt: r.created_at as number,
  width: (r.width as number | null) ?? null,
  height: (r.height as number | null) ?? null,
  bytes: (r.bytes as number | null) ?? null,
  statusAt: (r.status_at as number | null) ?? null,
});
