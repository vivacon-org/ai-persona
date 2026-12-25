/** How the persona earns with an offer. It decides what the post and the page have to say about it. */
export enum OfferKind {
  /** A commission for every sale through the link. */
  AFFILIATE = "affiliate",
  /** A brand pays for the post. */
  SPONSORED = "sponsored",
  /** The user's own shop, course or membership. */
  OWN = "own",
}
