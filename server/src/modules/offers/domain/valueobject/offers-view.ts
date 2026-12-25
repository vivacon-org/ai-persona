import type { LinkPage } from "@/modules/offers/domain/entity/link-page";
import type { Offer } from "@/modules/offers/domain/entity/offer";
import type { OfferDay } from "./offer-day";
import type { OfferEarning } from "./offer-earning";

/** The Earn tab. */
export type OffersView = {
  page: LinkPage | null;
  /** clicks: of the last statsDays days; posts: published posts that promote it. */
  offers: (Offer & { clicks: number; posts: number })[];
  days: OfferDay[];
  earnings: OfferEarning[];
  statsDays: number;
};
