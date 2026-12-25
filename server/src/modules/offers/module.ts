import type { Clock } from "@/modules/shared/domain/port/clock";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { OfferUsage } from "./domain/port/offer-usage";
import { OffersService } from "./domain/service/offers-service";
import { PublicLinkPageService } from "./domain/service/public-link-page-service";
import { LinkPageRepoImpl } from "./infra/persistence/link-page-repo-impl";
import { OfferRepoImpl } from "./infra/persistence/offer-repo-impl";
import { PublicLinkPageRepoImpl } from "./infra/persistence/public-link-page-repo-impl";

export type OffersModule = { offersService: OffersService };

export type OffersModuleDeps = {
  database: Database;
  /** Every repository reads and writes this persona's rows only. */
  personaId: string;
  offerUsage: OfferUsage;
  clock: Clock;
};

/** Wires the offers and the public page of one persona. */
export function buildOffersModule({ database, personaId, offerUsage, clock }: OffersModuleDeps): OffersModule {
  return {
    offersService: new OffersService(
      new OfferRepoImpl(database, personaId),
      new LinkPageRepoImpl(database, personaId),
      offerUsage,
      clock,
    ),
  };
}

/** The public pages, for visitors: over all personas. */
export function buildPublicLinkPages(database: Database, clock: Clock): PublicLinkPageService {
  return new PublicLinkPageService(new PublicLinkPageRepoImpl(database), clock);
}
