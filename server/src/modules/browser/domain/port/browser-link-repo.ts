import type { BrowserLink } from "@/modules/browser/domain/entity/browser-link";

export interface BrowserLinkRepo {
  find(): Promise<BrowserLink | null>;
  /** Stores the hash of a new key; the one before stops working. */
  replace(key: string, now: number): Promise<void>;
  remove(): Promise<void>;
  seen(now: number): Promise<void>;
  /** null: go on. */
  pause(reason: string | null): Promise<void>;
}
