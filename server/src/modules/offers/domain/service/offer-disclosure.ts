import type { Offer } from "@/modules/offers/domain/entity/offer";
import { OfferKind } from "@/modules/offers/domain/valueobject/offer-kind";

/** Words readers understand as advertising, in English and Vietnamese. */
const DISCLOSED: RegExp =
  /(?<![\p{L}\p{N}_])(?:ads?|advert|advertisement|affiliate|affiliatelink|sponsored|paidpartnership|paid partnership|quangcao|quảng cáo|tiepthilienket|tiếp thị liên kết)(?![\p{L}\p{N}_])/iu;

const TAG = "#ad";

/** Somebody else pays for it, so the post has to say so. */
export function needsDisclosure(offer: Pick<Offer, "kind">): boolean {
  return offer.kind !== OfferKind.OWN;
}

export function isDisclosed(caption: string, hashtags: readonly string[]): boolean {
  return DISCLOSED.test(caption) || hashtags.some((tag) => DISCLOSED.test(tag));
}

/** The caption with "#ad" at its start, where it is seen without opening the post, unless it says so already. */
export function withDisclosure(caption: string, maxLength: number): string {
  if (isDisclosed(caption, [])) return caption;
  return `${TAG} ${caption}`.trim().slice(0, maxLength);
}
