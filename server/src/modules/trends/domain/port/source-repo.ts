import type { Source } from "../entity/source";

export interface SourceRepo {
  list(): Promise<Source[]>;
  find(id: string): Promise<Source | null>;
  save(source: Source): Promise<void>;
  remove(id: string): Promise<void>;
  clearCursors(): Promise<void>;
}
