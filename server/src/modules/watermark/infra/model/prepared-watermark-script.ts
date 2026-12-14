import type { RemovalEngineMode } from "../export-script-node";

export interface PreparedWatermarkScript {
  ok: boolean;
  name?: string;
  preferredSlug?: string;
  description?: string;
  scriptSource?: string;
  mode?: RemovalEngineMode;
  reason?: string;
}
