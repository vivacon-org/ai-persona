import type { Candidate } from "@/modules/studio/domain/entity/candidate";

export interface CandidateRepo {
  find(id: string): Promise<Candidate | null>;
  /** Those that exist, in any order. */
  findMany(ids: readonly string[]): Promise<Candidate[]>;
  list(): Promise<Candidate[]>;
  save(c: Candidate): Promise<void>;
}
