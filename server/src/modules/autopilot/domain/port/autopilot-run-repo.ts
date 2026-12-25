import type { AutopilotRun } from "@/modules/autopilot/domain/entity/autopilot-run";
import type { RunMedia } from "@/modules/autopilot/domain/valueobject/run-media";

export interface AutopilotRunRepo {
  find(id: string): Promise<AutopilotRun | null>;
  /** Being prepared, waiting for approval, or approved for a time after `since`; by planned time. */
  listOpen(since: number): Promise<AutopilotRun[]>;
  /** Given up after `since`, newest first. */
  listFailed(since: number): Promise<AutopilotRun[]>;
  /** False when another open run has this time already. */
  add(run: AutopilotRun): Promise<boolean>;
  /**
   * Takes the run for one step, so two workers never pay for the same picture. A lease left behind by a step that
   * stopped half way counts as a failure. Null: not to be prepared, or taken.
   */
  claim(id: string, now: number, leaseUntil: number): Promise<AutopilotRun | null>;
  /** Saves next when the run is still as it was in before; false when it changed meanwhile. */
  save(before: AutopilotRun, next: AutopilotRun): Promise<boolean>;
  /** What the newest run made; null when there is none. */
  lastMedia(): Promise<RunMedia | null>;
  startedSince(since: number): Promise<number>;
  /** Runs that became a post and were not rejected, without this one. */
  countPosts(exceptId: string): Promise<number>;
  prune(before: number): Promise<void>;
}
