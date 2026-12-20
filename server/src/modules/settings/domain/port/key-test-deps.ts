import type { Config } from "@/modules/shared/domain/valueobject/config";

export type KeyTestDeps = {
  config: Config;
  youtubeClient: { check(): Promise<string> };
  geminiClient: { check(): Promise<string> };
  metaClient: { get(path: string, params: Record<string, string>): Promise<{ username?: string; name?: string }> };
  watermark?: { generalAvailable: boolean; check(): Promise<{ ok: boolean; message: string }> } | null;
};
