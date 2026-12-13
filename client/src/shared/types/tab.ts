import type { Status } from "@/shared/api/api";

export type Tab = "today" | "trends" | "candidates" | "watermark" | "publish" | "setup";

export interface ToastAction {
  label: string;
  run: () => void;
}

export type Notify = (message: string, kind?: "ok" | "error", action?: ToastAction) => void;

/** What waits for the user in each step of the workflow (shown as badges and on Today). */
export interface Counts {
  needPrompt: number;
  needImages: number;
  toReview: number;
  ready: number;
  drafts: number;
  failed: number;
  scheduled: number;
}

export interface TabProps {
  notify: Notify;
  go: (tab: Tab) => void;
  status: Status | null;
  counts: Counts | null;
  /** Reloads status and the badges after a change. */
  refresh: () => void;
  /** This tab is the one on screen. Tabs reload their data when they become active. */
  active: boolean;
}
