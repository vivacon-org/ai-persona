import type { Hono } from "hono";
import type { CandidatesService } from "@/modules/studio";

/** Watermark routes provided by the current runtime. */
export interface WatermarkFeature {
  readonly generalAvailable: boolean;
  readonly customAvailable: boolean;
  mount(app: Hono, studio?: CandidatesService): void;
  /** Forgets attempts from before this time (housekeeping). */
  prune(before: number): Promise<void>;
}
