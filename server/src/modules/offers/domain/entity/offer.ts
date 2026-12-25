import type { OfferKind } from "@/modules/offers/domain/valueobject/offer-kind";

/** Something the persona recommends and earns with. */
export type Offer = {
  id: string;
  kind: OfferKind;
  title: string;
  url: string;
  /** What it is and why it is good, in the user's words. The only facts the AI may use. */
  details: string;
  /** Promo code, or empty. */
  code: string;
  /** Listed on the public page. */
  shown: boolean;
  createdAt: number;
  updatedAt: number;
};
