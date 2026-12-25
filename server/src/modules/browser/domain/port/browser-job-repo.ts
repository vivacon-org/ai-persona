import type { BrowserJob } from "@/modules/browser/domain/entity/browser-job";
import type { BrowserJobStatus } from "@/modules/browser/domain/valueobject/browser-job-status";
import type { FailRule } from "@/modules/browser/domain/valueobject/fail-rule";

export interface BrowserJobRepo {
  find(id: string): Promise<BrowserJob | null>;
  /** The job of the same order whose file is not taken yet. */
  findOpen(requestKey: string): Promise<BrowserJob | null>;
  /** False when another request added the same order first. */
  add(job: BrowserJob): Promise<boolean>;
  /** Starts the oldest waiting job for a tab; null while one runs, while paused, or without a job. */
  claim(worker: string, now: number): Promise<BrowserJob | null>;
  /** Moves a job on. False when it was not in the expected status any more. */
  move(from: BrowserJobStatus, next: BrowserJob, now: number): Promise<boolean>;
  fail(rules: readonly FailRule[], now: number): Promise<void>;
  /** used: started or waiting jobs since then, without the ones taken back. */
  count(since: number): Promise<{ queued: number; running: number; used: number }>;
  prune(before: number): Promise<void>;
}
