import type { GeminiClient } from "./model/gemini-client";
import type { ModelList } from "./model/model-list";

/** Gemini's model list, read at most once an hour. Empty when it cannot be read (no key, network). */
export class ModelCatalog implements ModelList {
  private cache: { at: number; list: string[] } | null = null;
  constructor(
    private geminiClient: GeminiClient,
    private now: () => number = Date.now,
  ) {}
  async list(): Promise<string[]> {
    if (this.cache && this.now() - this.cache.at < 3_600_000) return this.cache.list;
    try {
      this.cache = { at: this.now(), list: await this.geminiClient.listModels() };
      return this.cache.list;
    } catch {
      this.cache = null;
      return [];
    }
  }
}
