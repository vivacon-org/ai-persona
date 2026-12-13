import type { Sql } from "../../../shared/infra/persistence/sqlite";
import type { Candidate } from "../../domain/entity/candidate";
import type { CandidateRepo } from "../../domain/port/candidate-repo";

export class SqliteCandidateRepo implements CandidateRepo {
  constructor(private db: Sql) {}
  async find(id: string): Promise<Candidate | null> {
    const r = await this.db.get("SELECT data FROM candidates WHERE id = ?", id);
    return r ? toCandidate(r.data as string) : null;
  }
  async list(): Promise<Candidate[]> {
    return (await this.db.all("SELECT data FROM candidates ORDER BY created_at DESC, id")).map((r) => toCandidate(r.data as string));
  }
  async save(c: Candidate): Promise<void> {
    await this.db.run("INSERT OR REPLACE INTO candidates VALUES (?,?,?,?,?)", c.id, c.postId, JSON.stringify(c), c.status, c.createdAt);
  }
}

function toCandidate(data: string): Candidate {
  const c = JSON.parse(data) as Candidate;
  return { ...c, media: c.media ?? [], ideas: c.ideas ?? (c.media ?? []).map(() => null) };
}
