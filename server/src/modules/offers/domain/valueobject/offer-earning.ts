/** What an offer paid in one month, as the user typed it from the partner's report. */
export type OfferEarning = {
  offerId: string;
  /** YYYY-MM */
  month: string;
  /** ISO 4217 code, e.g. USD or VND. */
  currency: string;
  /** In hundredths of the currency. */
  amount: number;
};
