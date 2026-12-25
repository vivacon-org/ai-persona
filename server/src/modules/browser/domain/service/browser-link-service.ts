import type { BrowserLink } from "@/modules/browser/domain/entity/browser-link";
import type { BrowserJobRepo } from "@/modules/browser/domain/port/browser-job-repo";
import type { BrowserLinkRepo } from "@/modules/browser/domain/port/browser-link-repo";
import { BROWSER_RULES } from "@/modules/browser/domain/valueobject/browser-rules";
import type { BrowserStatus } from "@/modules/browser/domain/valueobject/browser-status";
import { DAY, type Clock } from "@/modules/shared/domain/port/clock";
import { newId } from "@/modules/shared/domain/util/utils";

/** The connection between a persona and the extension in its user's browser. */
export class BrowserLinkService {
  constructor(
    private browserLinkRepo: BrowserLinkRepo,
    private browserJobRepo: BrowserJobRepo,
    private clock: Clock,
  ) {}

  /** A new key, shown once. The one before stops working. */
  async connect(): Promise<string> {
    const key: string = `bw_${newId()}${newId()}`.replaceAll("-", "");
    await this.browserLinkRepo.replace(key, this.clock.now());
    return key;
  }

  /** The extension can do nothing any more, and waiting jobs are given back. */
  async disconnect(): Promise<void> {
    await this.browserLinkRepo.remove();
    await this.browserJobRepo.fail([{ status: "queued", error: "The browser was disconnected." }], this.clock.now());
  }

  async status(): Promise<BrowserStatus> {
    const now: number = this.clock.now();
    const [link, { queued, running, used }]: [BrowserLink | null, { queued: number; running: number; used: number }] =
      await Promise.all([this.browserLinkRepo.find(), this.browserJobRepo.count(now - DAY)]);
    return {
      linked: link !== null,
      connected: link !== null && link.seenAt > 0,
      extension: link !== null && (running > 0 || now - link.seenAt < BROWSER_RULES.seenMs),
      paused: link?.paused ?? null,
      queued,
      running,
      usedToday: used,
      dailyLimit: BROWSER_RULES.dailyLimit,
    };
  }
}
