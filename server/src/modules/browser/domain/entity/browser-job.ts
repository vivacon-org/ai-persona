import type { BrowserJobKind } from "@/modules/browser/domain/valueobject/browser-job-kind";
import type { BrowserJobStatus } from "@/modules/browser/domain/valueobject/browser-job-status";
import type { BrowserOutput } from "@/modules/browser/domain/valueobject/browser-output";
import type { BrowserPicture } from "@/modules/browser/domain/valueobject/browser-picture";

/** One picture or video for the user's browser to make. */
export type BrowserJob = {
  id: string;
  /** The same for the same order. */
  requestKey: string;
  kind: BrowserJobKind;
  prompt: string;
  tall: boolean;
  pictures: readonly BrowserPicture[];
  status: BrowserJobStatus;
  error: string | null;
  output: BrowserOutput | null;
  createdAt: number;
};
