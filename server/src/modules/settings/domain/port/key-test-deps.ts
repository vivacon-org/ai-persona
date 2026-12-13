import type { Config } from "../../../shared/domain/valueobject/config";

export interface KeyTestDeps {
  config: Config;
  gemini: { check(): Promise<string> };
  meta: { get(path: string, params: Record<string, string>): Promise<{ username?: string; name?: string }> };
  watermark?: { generalAvailable: boolean; check(): Promise<{ ok: boolean; message: string }> } | null;
}
