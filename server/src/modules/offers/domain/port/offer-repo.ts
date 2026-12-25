import type { Offer } from "@/modules/offers/domain/entity/offer";
import type { OfferDay } from "@/modules/offers/domain/valueobject/offer-day";
import type { OfferEarning } from "@/modules/offers/domain/valueobject/offer-earning";

export interface OfferRepo {
  /** Newest first, each with its clicks since the day. */
  list(sinceDay: string): Promise<(Offer & { clicks: number })[]>;
  find(id: string): Promise<Offer | null>;
  /** False when the persona already has max offers; an existing offer is always saved. */
  save(offer: Offer, max: number): Promise<boolean>;
  /** Removes the offer with its clicks and earnings. */
  remove(id: string): Promise<void>;
  /** Oldest first; days without a visit are left out. */
  days(sinceDay: string): Promise<OfferDay[]>;
  /** Newest month first. */
  earnings(): Promise<OfferEarning[]>;
  /** Replaces the amount of that month and currency; 0 removes it. */
  setEarning(earning: OfferEarning): Promise<void>;
  pruneStats(beforeDay: string): Promise<void>;
}
