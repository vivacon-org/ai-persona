import type { Hono } from "hono";

/** Watermark routes provided by the current runtime. */
export interface WatermarkFeature {
  readonly generalAvailable: boolean;
  readonly customAvailable: boolean;
  mount(app: Hono): void;
  check(): Promise<{ ok: boolean; message: string }>;
}
