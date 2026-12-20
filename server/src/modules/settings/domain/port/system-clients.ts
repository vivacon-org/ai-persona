export type SystemClients = {
  youtubeClient: { check(): Promise<string> };
  geminiClient: { readonly configured: boolean; check(): Promise<string> };
  quotaLimiter: {
    usedToday(model: string): Promise<number>;
    usedTodayAll(): Promise<Record<string, number>>;
  };
  modelList: { list(): Promise<string[]> };
  metaClient: {
    readonly configured: boolean;
    readonly usage: number;
    readonly pausedUntil: number | null;
    get(path: string, params: Record<string, string>): Promise<{ username?: string; name?: string }>;
  };
};
