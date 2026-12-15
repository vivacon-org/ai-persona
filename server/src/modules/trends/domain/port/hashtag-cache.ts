/** Instagram allows 30 different hashtags per 7 days; known ids are reused for free. */
export interface HashtagCache {
  id(name: string): Promise<string | null>;
  usedSince(since: number): Promise<number>;
  window(since: number, week: number): Promise<{ name: string; lastUsedAt: number; freeAt: number }[]>;
  save(name: string, igId: string, at: number): Promise<void>;
  markUsed(name: string, at: number): Promise<void>;
}
