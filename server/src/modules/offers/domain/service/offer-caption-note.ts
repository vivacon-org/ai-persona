import type { Offer } from "@/modules/offers/domain/entity/offer";
import { needsDisclosure } from "./offer-disclosure";

/**
 * What the AI is told when a caption has to sell an offer. The persona does not exist, so she cannot have used
 * anything: a made-up experience is a false review, whoever writes it.
 */
export function offerCaptionNote(offer: Offer): string {
  return [
    `This post promotes an offer: ${offer.title}.`,
    offer.details ? `What is true about it: ${offer.details}` : "",
    offer.code ? `Promo code to mention exactly as written: ${offer.code}` : "",
    "Rules for this caption, above all others:",
    "- The persona is AI-generated. Never say or suggest that she bought, owns, used, wore, ate or tested it.",
    "- Use only the facts above. Never invent a price, discount, result, number, deadline or review.",
    "- Give one concrete reason to look at it that fits the photo, then one short call to action: the link is in the bio.",
    needsDisclosure(offer) ? "- Start the caption with #ad." : "",
  ]
    .filter(Boolean)
    .join("\n");
}
