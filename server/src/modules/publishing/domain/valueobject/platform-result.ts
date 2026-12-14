import type { Platform } from "./platform";

export type PlatformResult = {
  platform: Platform;
  ok: boolean;
  id?: string;
  permalink?: string;
  error?: string;
};
