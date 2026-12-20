import type { Candidate } from "@/modules/studio/domain/entity/candidate";

export interface CandidateRepo {
  find(id: string): Promise<Candidate | null>;
  list(): Promise<Candidate[]>;
  save(c: Candidate): Promise<void>;
}
