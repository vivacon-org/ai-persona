import type { Hono } from "hono";
import type { WatermarkCleaner } from "@/modules/autopilot";
import type { CandidatesService } from "@/modules/studio";

/** Watermark routes provided by the current runtime. Its clean() uses the saved scripts, without AI. */
export interface WatermarkFeature extends WatermarkCleaner {
  readonly generalAvailable: boolean;
  readonly customAvailable: boolean;
  mount(app: Hono, studio?: CandidatesService): void;
  /** Forgets attempts from before this time (housekeeping). */
  prune(before: number): Promise<void>;
}
