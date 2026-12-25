import type { LinkPage } from "@/modules/offers/domain/entity/link-page";
import type { Offer } from "@/modules/offers/domain/entity/offer";

/** What a visitor sees. Nothing else of a persona leaves the server without a login. */
export type PublicLinkPage = Pick<LinkPage, "handle" | "title" | "bio"> & {
  offers: Pick<Offer, "id" | "kind" | "title" | "url" | "details" | "code">[];
};
