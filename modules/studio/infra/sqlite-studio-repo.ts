import { placeholders, type Sql } from "../../shared/infra/sqlite";
import type { Candidate, CandidateRepo } from "../domain/candidate";
import type { FlowResult, ResultRepo } from "../domain/flow-result";

type Row = Record<string, any>;

export class SqliteCandidateRepo implements CandidateRepo {
  constructor(private db: Sql) {}
  async find(id: string) {
    const r = await this.db.get("SELECT data FROM candidates WHERE id = ?", id) as Row | undefined;
    return r ? toCandidate(r.data) : null;
  }
  async list() {
    return (await this.db.all("SELECT data FROM candidates ORDER BY created_at DESC, id") as Row[]).map((r) => toCandidate(r.data));
  }
  async save(c: Candidate) {
    await this.db.run("INSERT OR REPLACE INTO candidates VALUES (?,?,?,?,?)", c.id, c.postId, JSON.stringify(c), c.status, c.createdAt);
  }
}

function toCandidate(data: string): Candidate {
  const c = JSON.parse(data) as Candidate;
  return { ...c, media: c.media ?? [], ideas: c.ideas ?? (c.media ?? []).map(() => null) };
}

export class SqliteResultRepo implements ResultRepo {
  constructor(private db: Sql) {}
  async find(id: string) {
    const r = await this.db.get("SELECT * FROM results WHERE id = ?", id) as Row | undefined;
    return r ? toResult(r) : null;
  }
  async findMany(ids: string[]) {
    const out = new Map<string, FlowResult>();
    const unique = [...new Set(ids)].filter(Boolean);
    for (let i = 0; i < unique.length; i += 900) {
      const chunk = unique.slice(i, i + 900);
      const rows = await this.db.all(`SELECT * FROM results WHERE id IN (${placeholders(chunk.length)})`, ...chunk) as Row[];
      for (const r of rows) out.set(r.id, toResult(r));
    }
    return out;
  }
  async list() {
    return (await this.db.all("SELECT * FROM results ORDER BY created_at DESC, id") as Row[]).map(toResult);
  }
  async save(r: FlowResult) {
    await this.db.run(`INSERT OR REPLACE INTO results (id, candidate_id, file, status, created_at, media_index, width, height, bytes, status_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, r.id, r.candidateId, r.file, r.status, r.createdAt, r.mediaIndex, r.width ?? null, r.height ?? null, r.bytes ?? null, r.statusAt ?? null);
  }
  async remove(id: string) {
    await this.db.run("DELETE FROM results WHERE id = ?", id);
  }
  async removeMany(ids: string[]) {
    const unique = [...new Set(ids)].filter(Boolean);
    for (let i = 0; i < unique.length; i += 900) {
      const chunk = unique.slice(i, i + 900);
      await this.db.run(`DELETE FROM results WHERE id IN (${placeholders(chunk.length)})`, ...chunk);
    }
  }
}

const toResult = (r: Row): FlowResult =>
  ({ id: r.id, candidateId: r.candidate_id, mediaIndex: r.media_index ?? null, file: r.file, status: r.status, createdAt: r.created_at,
    width: r.width ?? null, height: r.height ?? null, bytes: r.bytes ?? null, statusAt: r.status_at ?? null });
