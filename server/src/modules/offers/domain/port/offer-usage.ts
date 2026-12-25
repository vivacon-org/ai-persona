/** What the offers module needs to know about posts. Implemented by the publishing side (app/build.ts). */
export interface OfferUsage {
  /** Published posts per offer id. */
  publishedPosts(): Promise<ReadonlyMap<string, number>>;
}
