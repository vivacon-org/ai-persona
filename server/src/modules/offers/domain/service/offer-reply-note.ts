import type { Offer } from "@/modules/offers/domain/entity/offer";
import { needsDisclosure } from "./offer-disclosure";

/** What the AI may say about the public page when it drafts an answer to a comment. Empty: nothing to say. */
export function offerReplyNote(offers: readonly Offer[]): string {
  if (offers.length === 0) return "";
  return [
    "The link in the bio opens a page with these offers:",
    ...offers.map(
      ({ title, details, kind }) =>
        `- ${title}${details ? ` (${details})` : ""}${needsDisclosure({ kind }) ? " [affiliate or paid]" : ""}`,
    ),
    "Only when the comment asks about one of them, or where to get something in the post that is one of them, say that it",
    'is on the page in the bio. For one marked [affiliate or paid], add "(ad)". Never write the address, never offer',
    "anything unasked, and never say that the persona used it.",
  ].join("\n");
}
