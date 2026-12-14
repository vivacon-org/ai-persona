import type { RemovalEngineMode } from "../export-script-node";

export type PreparedWatermarkScript = {
  ok: boolean;
  name?: string;
  preferredSlug?: string;
  description?: string;
  scriptSource?: string;
  mode?: RemovalEngineMode;
  reason?: string;
};
