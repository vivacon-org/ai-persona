import type { FlowResult } from "@/modules/studio/domain/entity/flow-result";

export interface ResultRepo {
  find(id: string): Promise<FlowResult | null>;
  findMany(ids: string[]): Promise<Map<string, FlowResult>>;
  list(): Promise<FlowResult[]>;
  /** The results of these candidates (ideas), newest first. */
  listByCandidates(candidateIds: string[]): Promise<FlowResult[]>;
  save(r: FlowResult): Promise<void>;
  replaceFile(id: string, expectedFile: string, file: string, bytes: number): Promise<boolean>;
  remove(id: string): Promise<void>;
  removeMany(ids: string[]): Promise<void>;
}
