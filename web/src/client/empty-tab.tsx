import type { TabProps } from "./App";

/** Placeholder used when FEATURE_WATERMARK_REMOVAL=false (Cloudflare / CI builds exclude src/watermark/ entirely). */
export function WatermarkTab(_props: TabProps) {
  return null;
}
