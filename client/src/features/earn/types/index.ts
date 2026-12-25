export type OfferKind = "affiliate" | "sponsored" | "own";

export type OfferInput = {
  kind: OfferKind;
  title: string;
  url: string;
  details: string;
  code: string;
  shown: boolean;
};

/** clicks: of the last statsDays days; posts: published posts that promote it. */
export type Offer = OfferInput & { id: string; clicks: number; posts: number };

export type LinkPage = { handle: string; title: string; bio: string; published: boolean };

/** amount in hundredths of the currency. */
export type Earning = { offerId: string; month: string; currency: string; amount: number };

export type OffersView = {
  page: LinkPage | null;
  offers: Offer[];
  days: { day: string; views: number; clicks: number }[];
  earnings: Earning[];
  statsDays: number;
};
