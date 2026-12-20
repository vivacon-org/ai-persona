import type { FlowResult } from "@/modules/studio/domain/entity/flow-result";

export interface ResultRepo {
  find(id: string): Promise<FlowResult | null>;
  findMany(ids: string[]): Promise<Map<string, FlowResult>>;
  list(): Promise<FlowResult[]>;
  save(r: FlowResult): Promise<void>;
  remove(id: string): Promise<void>;
  removeMany(ids: string[]): Promise<void>;
}
