import type { BrowserMedia } from "@/modules/browser/domain/valueobject/browser-media";
import type { BrowserOrder } from "@/modules/browser/domain/valueobject/browser-order";

/** For a plugin whose service has no API: the user's own signed-in browser does the work. */
export interface BrowserJobs {
  /** Whether the extension has asked for work with this persona's key. */
  connected(): Promise<boolean>;
  /** Says how it is, or throws what the user has to do first. Starts nothing. */
  check(service: string): Promise<string>;
  /** Waits for the result. Throws "unavailable" when nothing can be started now. */
  make(order: BrowserOrder): Promise<BrowserMedia>;
}
