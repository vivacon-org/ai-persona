/** Hand-made lists, capped on write. Our own numbers: a page with more links than this is not read. */
export const OFFER_LIMITS = {
  offers: 30,
  title: 80,
  url: 1000,
  details: 300,
  code: 40,
  pageTitle: 60,
  bio: 200,
  /** The numbers shown next to the offers. */
  statsDays: 30,
} as const;
