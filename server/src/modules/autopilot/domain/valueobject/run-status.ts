export enum RunStatus {
  /** Pictures are made and checked. */
  PREPARING = "preparing",
  /** Finished: waits for the user. */
  REVIEW = "review",
  /** Scheduled, by the user or (when they chose so) by Autopilot. */
  APPROVED = "approved",
  REJECTED = "rejected",
  FAILED = "failed",
}
