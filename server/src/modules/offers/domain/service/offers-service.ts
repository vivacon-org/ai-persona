import { DAY, type Clock } from "@/modules/shared/domain/port/clock";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { newId } from "@/modules/shared/domain/util/utils";
import type { LinkPage } from "@/modules/offers/domain/entity/link-page";
import type { Offer } from "@/modules/offers/domain/entity/offer";
import type { LinkPageRepo } from "@/modules/offers/domain/port/link-page-repo";
import type { OfferRepo } from "@/modules/offers/domain/port/offer-repo";
import type { OfferUsage } from "@/modules/offers/domain/port/offer-usage";
import type { OfferEarning } from "@/modules/offers/domain/valueobject/offer-earning";
import type { OfferInput } from "@/modules/offers/domain/valueobject/offer-input";
import { OFFER_LIMITS } from "@/modules/offers/domain/valueobject/offer-limits";
import type { OffersView } from "@/modules/offers/domain/valueobject/offers-view";
import { utcDay } from "./utc-day";

const HANDLE: RegExp = /^[a-z0-9](?:[a-z0-9._-]{1,28})[a-z0-9]$/;
const MONTH: RegExp = /^20\d{2}-(?:0[1-9]|1[0-2])$/;
const CURRENCY: RegExp = /^[A-Z]{3}$/;
/** One hundred billion, in hundredths: enough for any currency, and exact in a JavaScript number. */
const MAX_AMOUNT = 1e13;

/** What a persona earns with: its offers, the public page that lists them, and what they brought in. */
export class OffersService {
  constructor(
    private offerRepo: OfferRepo,
    private linkPageRepo: LinkPageRepo,
    private offerUsage: OfferUsage,
    private clock: Clock,
  ) {}

  async view(): Promise<OffersView> {
    const since: string = utcDay(this.clock.now() - (OFFER_LIMITS.statsDays - 1) * DAY);
    const [page, offers, days, earnings, posts] = await Promise.all([
      this.linkPageRepo.find(),
      this.offerRepo.list(since),
      this.offerRepo.days(since),
      this.offerRepo.earnings(),
      this.offerUsage.publishedPosts(),
    ]);
    return {
      page,
      offers: offers.map((offer) => ({ ...offer, posts: posts.get(offer.id) ?? 0 })),
      days,
      earnings,
      statsDays: OFFER_LIMITS.statsDays,
    };
  }

  find(id: string): Promise<Offer | null> {
    return this.offerRepo.find(id);
  }

  async require(id: string): Promise<Offer> {
    const offer: Offer | null = await this.offerRepo.find(id);
    if (!offer) throw new DomainError("This offer no longer exists.", "not_found");
    return offer;
  }

  /** Visitors can open the public page now. */
  async pagePublished(): Promise<boolean> {
    return (await this.linkPageRepo.find())?.published ?? false;
  }

  /** What visitors can open now; empty while the page is not published. */
  async publicOffers(): Promise<Offer[]> {
    if (!(await this.pagePublished())) return [];
    return (await this.offerRepo.list(utcDay(this.clock.now()))).filter((offer) => offer.shown);
  }

  async create(input: OfferInput): Promise<Offer> {
    const now: number = this.clock.now();
    return this.save({ id: newId(), ...cleanOffer(input), createdAt: now, updatedAt: now });
  }

  async update(id: string, input: OfferInput): Promise<Offer> {
    const offer: Offer = await this.require(id);
    return this.save({ ...offer, ...cleanOffer(input), updatedAt: this.clock.now() });
  }

  async remove(id: string): Promise<void> {
    await this.require(id);
    await this.offerRepo.remove(id);
  }

  async savePage(input: LinkPage): Promise<LinkPage> {
    const page: LinkPage = {
      handle: input.handle.trim().replace(/^@/, "").toLowerCase(),
      title: limited(input.title, OFFER_LIMITS.pageTitle),
      bio: limited(input.bio, OFFER_LIMITS.bio),
      published: input.published,
    };
    if (!HANDLE.test(page.handle))
      throw new DomainError("Use 3 to 30 letters, numbers, dots, dashes or underscores for the address.");
    if (!page.title) throw new DomainError("Give the page a name.");
    if (!(await this.linkPageRepo.save(page, this.clock.now())))
      throw new DomainError("This address is taken. Choose another one.", "conflict");
    return page;
  }

  /** Amount in the currency itself, e.g. 12.5; 0 removes the month. */
  async setEarning({ amount, ...rest }: OfferEarning): Promise<void> {
    const earning: OfferEarning = {
      ...rest,
      currency: rest.currency.trim().toUpperCase(),
      amount: Math.round(amount * 100),
    };
    if (!MONTH.test(earning.month)) throw new DomainError("Choose a month.");
    if (!CURRENCY.test(earning.currency)) throw new DomainError("Use a currency code of 3 letters, like USD.");
    if (!(earning.amount >= 0 && earning.amount <= MAX_AMOUNT)) throw new DomainError("Enter an amount of 0 or more.");
    await this.require(earning.offerId);
    await this.offerRepo.setEarning(earning);
  }

  pruneStats(before: number): Promise<void> {
    return this.offerRepo.pruneStats(utcDay(before));
  }

  private async save(offer: Offer): Promise<Offer> {
    if (!(await this.offerRepo.save(offer, OFFER_LIMITS.offers)))
      throw new DomainError(`You can have ${OFFER_LIMITS.offers} offers. Delete one first.`, "conflict");
    return offer;
  }
}

function limited(text: string, max: number): string {
  const trimmed: string = text.trim();
  if (trimmed.length > max) throw new DomainError(`Too long: max ${max} characters`);
  return trimmed;
}

function cleanOffer(input: OfferInput): OfferInput {
  const title: string = limited(input.title, OFFER_LIMITS.title);
  if (!title) throw new DomainError("Give the offer a name.");
  return {
    kind: input.kind,
    title,
    url: webAddress(input.url),
    details: limited(input.details, OFFER_LIMITS.details),
    code: limited(input.code, OFFER_LIMITS.code),
    shown: input.shown,
  };
}

/** Only https links to a named site: the page is public, and a link must not run code or point into a network. */
function webAddress(raw: string): string {
  let url: URL;
  try {
    url = new URL(limited(raw, OFFER_LIMITS.url));
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new DomainError("Paste the whole link, starting with https://");
  }
  const named: boolean = /\.[a-z][a-z0-9-]*$/i.test(url.hostname);
  if (url.protocol !== "https:" || url.username || url.password || !named)
    throw new DomainError("Paste the whole link, starting with https://");
  return url.href;
}
