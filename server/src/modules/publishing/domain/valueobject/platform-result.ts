import type { Platform } from "./publication-status";

export interface PlatformResult {
  platform: Platform;
  ok: boolean;
  id?: string;
  permalink?: string;
  error?: string;
}
