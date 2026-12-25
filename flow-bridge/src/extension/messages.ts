import type { BridgeStatus, WorkerJob } from "../protocol.ts";
import type { RecipeSlot } from "./recipe.ts";

/** From the Flow tab to the background script, which is the only part that talks to the app or the bridge. */
export type BackgroundRequest =
  | { type: "claim"; worker: string }
  | { type: "status" }
  | { type: "resume" }
  /** Reads a result without handing it in, to see that it can be read. */
  | { type: "probe"; url: string }
  | { type: "output-url"; jobId: string; url: string; width: number; height: number }
  | { type: "output-data"; jobId: string; data: string; mimeType: string; width: number; height: number }
  | { type: "fail"; jobId: string; message: string }
  | { type: "pause"; reason: string };

export type BackgroundReply =
  { ok: true; job?: WorkerJob | null; status?: BridgeStatus; bytes?: number } | { ok: false; error: string };

/** From the popup to the Flow tab. */
export type TabRequest = { type: "state" } | { type: "work"; on: boolean } | { type: "record"; slot: RecipeSlot };
export type TabReply = { working: boolean; recording: boolean };
