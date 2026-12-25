import type { TranslationKey } from "@/shared/i18n";
import type { Status } from "./status";

export type Tab =
  | "today"
  | "autopilot"
  | "dashboard"
  | "trends"
  | "persona"
  | "candidates"
  | "watermark"
  | "publish"
  | "inbox"
  | "earn"
  | "setup";

export type ToastAction = {
  label: TranslationKey;
  run: () => void;
};

export type Notify = (message: string, kind?: "ok" | "error", action?: ToastAction) => void;

/** What waits for the user in each step of the workflow (shown as badges and on Today). */
export type Counts = {
  needPrompt: number;
  needImages: number;
  toReview: number;
  ready: number;
  failed: number;
  scheduled: number;
  /** Comments waiting for an answer. */
  inbox: number;
  /** Finished posts that wait for a yes. */
  toApprove: number;
};

export type TabProps = {
  notify: Notify;
  go: (tab: Tab) => void;
  status: Status | null;
  counts: Counts | null;
  /** Reloads status and the badges after a change. */
  refresh: () => void;
  /** This tab is the one on screen. Tabs reload their data when they become active. */
  active: boolean;
};
