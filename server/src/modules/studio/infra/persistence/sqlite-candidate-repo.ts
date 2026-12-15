import type { Database } from "../../../shared/infra/persistence/sqlite";
import type { Candidate } from "../../domain/entity/candidate";
import type { CandidateRepo } from "../../domain/port/candidate-repo";

export class SqliteCandidateRepo implements CandidateRepo {
  constructor(private db: Database) {}
  async find(id: string): Promise<Candidate | null> {
    const row: import("../../../shared/infra/persistence/sqlite").SqlRow | undefined = await this.db.get(
      "SELECT data FROM candidates WHERE id = ?",
      id,
    );
    return row ? toCandidate(row.data as string) : null;
  }
  async list(): Promise<Candidate[]> {
    return (await this.db.all("SELECT data FROM candidates ORDER BY created_at DESC, id")).map((row) =>
      toCandidate(row.data as string),
    );
  }
  async save(candidate: Candidate): Promise<void> {
    await this.db.run(
      "INSERT OR REPLACE INTO candidates VALUES (?,?,?,?,?)",
      candidate.id,
      candidate.postId,
      JSON.stringify(candidate),
      candidate.status,
      candidate.createdAt,
    );
  }
}

function toCandidate(data: string): Candidate {
  const candidate: Candidate = JSON.parse(data) as Candidate;
  return {
    ...candidate,
    media: candidate.media ?? [],
    ideas: candidate.ideas ?? (candidate.media ?? []).map(() => null),
  };
}
