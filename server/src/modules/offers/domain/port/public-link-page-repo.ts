import type { PublicLinkPage } from "@/modules/offers/domain/valueobject/public-link-page";

/** Reads by handle over all personas: the visitor has no login. Only published pages and shown offers. */
export interface PublicLinkPageRepo {
  find(handle: string): Promise<PublicLinkPage | null>;
  /** Counts a view (null) or a click on an offer that is on that page; anything else changes nothing. */
  count(handle: string, offerId: string | null, day: string): Promise<void>;
}
