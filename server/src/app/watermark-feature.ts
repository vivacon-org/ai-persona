import type { Hono } from "hono";

/** Watermark routes provided by the current runtime. */
export interface WatermarkFeature {
  readonly generalAvailable: boolean;
  readonly customAvailable: boolean;
  mount(app: Hono): void;
  /** Forgets attempts from before this time (housekeeping). */
  prune(before: number): Promise<void>;
}
