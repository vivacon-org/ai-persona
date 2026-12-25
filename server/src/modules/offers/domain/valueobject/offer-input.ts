import type { Offer } from "@/modules/offers/domain/entity/offer";

export type OfferInput = Omit<Offer, "id" | "createdAt" | "updatedAt">;
