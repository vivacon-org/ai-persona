import type { TextAi } from "@/modules/shared/domain/port/text-ai";
import type { ModelList } from "./model/model-list";

/** The text AI's model list, read at most once an hour. Empty when it cannot be read (not connected, network). */
export class ModelCatalog implements ModelList {
  private cache: { at: number; list: string[] } | null = null;
  constructor(
    private textAi: Pick<TextAi, "listModels">,
    private now: () => number = Date.now,
  ) {}
  async list(): Promise<string[]> {
    if (this.cache && this.now() - this.cache.at < 3_600_000) return this.cache.list;
    try {
      this.cache = { at: this.now(), list: await this.textAi.listModels() };
      return this.cache.list;
    } catch {
      this.cache = null;
      return [];
    }
  }
}
