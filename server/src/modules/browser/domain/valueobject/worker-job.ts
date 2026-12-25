import type { BrowserJobKind } from "./browser-job-kind";

/** A job as the extension gets it (flow-bridge/src/protocol.ts); the data of a file is base64. */
export type WorkerJob = {
  id: string;
  kind: BrowserJobKind;
  prompt: string;
  tall: boolean;
  files: { name: string; mimeType: string; data: string }[];
};
