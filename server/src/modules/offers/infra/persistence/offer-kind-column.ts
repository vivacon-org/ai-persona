import type { SqlValue } from "@/modules/shared/infra/persistence/model/database";
import { OfferKind } from "@/modules/offers/domain/valueobject/offer-kind";

/** An unknown kind counts as an affiliate link: rather one disclosure too many than a hidden ad. */
export function parseOfferKind(value: SqlValue | undefined): OfferKind {
  return Object.values(OfferKind).find((kind) => kind === value) ?? OfferKind.AFFILIATE;
}
