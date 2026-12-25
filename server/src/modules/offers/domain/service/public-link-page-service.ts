import type { Clock } from "@/modules/shared/domain/port/clock";
import type { PublicLinkPageRepo } from "@/modules/offers/domain/port/public-link-page-repo";
import type { PublicLinkPage } from "@/modules/offers/domain/valueobject/public-link-page";
import { utcDay } from "./utc-day";

const HANDLE_MAX = 30;

/** The public pages of all personas, for visitors without a login. */
export class PublicLinkPageService {
  constructor(
    private publicLinkPageRepo: PublicLinkPageRepo,
    private clock: Clock,
  ) {}

  async find(handle: string): Promise<PublicLinkPage | null> {
    return handle.length > HANDLE_MAX ? null : this.publicLinkPageRepo.find(handle.toLowerCase());
  }

  async count(handle: string, offerId: string | null): Promise<void> {
    if (handle.length <= HANDLE_MAX)
      await this.publicLinkPageRepo.count(handle.toLowerCase(), offerId, utcDay(this.clock.now()));
  }
}
