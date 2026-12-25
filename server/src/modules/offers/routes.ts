import type { Hono } from "hono";
import { jsonBody } from "@/modules/shared/infra/http/request-body";
import {
  expectBoolean,
  expectEnum,
  expectOptionalString,
  expectString,
} from "@/modules/shared/infra/http/request-validators";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import type { OffersService } from "./domain/service/offers-service";
import type { OfferInput } from "./domain/valueobject/offer-input";
import { OfferKind } from "./domain/valueobject/offer-kind";

const KINDS: readonly OfferKind[] = Object.values(OfferKind);

function parseOffer(data: JsonObject): OfferInput {
  return {
    kind: expectEnum(data, "kind", KINDS),
    title: expectString(data, "title"),
    url: expectString(data, "url"),
    details: expectOptionalString(data, "details"),
    code: expectOptionalString(data, "code"),
    shown: expectBoolean(data, "shown"),
  };
}

function expectAmount(data: JsonObject): number {
  const value: JsonValue | undefined = data.amount;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new DomainError("Enter an amount of 0 or more.");
  return value;
}

/** Earn tab: the offers of the open persona, its public page and what it earned. */
export function offerRoutes(app: Hono, { offersService }: { offersService: OffersService }): void {
  app.get("/api/offers", async (ctx) => ctx.json(await offersService.view()));
  app.post("/api/offers", jsonBody(parseOffer), async (ctx) =>
    ctx.json(await offersService.create(ctx.req.valid("json"))),
  );
  app.put("/api/offers/:id", jsonBody(parseOffer), async (ctx) =>
    ctx.json(await offersService.update(ctx.req.param("id"), ctx.req.valid("json"))),
  );
  app.delete("/api/offers/:id", async (ctx) => {
    await offersService.remove(ctx.req.param("id"));
    return ctx.json({ ok: true });
  });
  app.put(
    "/api/offers/:id/earnings",
    jsonBody((data) => ({
      month: expectString(data, "month"),
      currency: expectString(data, "currency"),
      amount: expectAmount(data),
    })),
    async (ctx) => {
      await offersService.setEarning({ offerId: ctx.req.param("id"), ...ctx.req.valid("json") });
      return ctx.json({ ok: true });
    },
  );
  app.put(
    "/api/link-page",
    jsonBody((data) => ({
      handle: expectString(data, "handle"),
      title: expectString(data, "title"),
      bio: expectOptionalString(data, "bio"),
      published: expectBoolean(data, "published"),
    })),
    async (ctx) => ctx.json(await offersService.savePage(ctx.req.valid("json"))),
  );
}
