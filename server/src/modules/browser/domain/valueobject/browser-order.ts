import type { BrowserJobKind } from "./browser-job-kind";

/** What a plugin asks the user's browser to make. */
export type BrowserOrder = {
  /** The service whose page does the work, as the user knows it. Used in messages. */
  service: string;
  kind: BrowserJobKind;
  prompt: string;
  pictures: readonly { bytes: Uint8Array; mimeType: string; name: string }[];
  /** A picture for a whole phone screen (9:16). The user shows the extension the steps for it apart. */
  tall: boolean;
  timeoutMs: number;
};
