export type KeyTestDeps = {
  metaClient: { check(): Promise<string> };
  youtubeClient: { check(): Promise<string> };
  tiktokClient: { check(): Promise<string> };
  geminiClient: { check(): Promise<string> };
  watermark?: { generalAvailable: boolean; check(): Promise<{ ok: boolean; message: string }> } | null;
};
