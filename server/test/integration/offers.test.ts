import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { makeApp } from "@/app/app";
import type { Container } from "@/app/build";
import { localRuntime } from "@/app/container";
import { buildPlatform, type Platform } from "@/app/platform";
import type { Runtime } from "@/app/runtime";
import { OfferKind, type Offer } from "@/modules/offers";
import type { OffersView } from "@/modules/offers/domain/valueobject/offers-view";
import type { Publication } from "@/modules/publishing";
import { ResultRepoImpl, ResultStatus } from "@/modules/studio";
import { MemoryMailer, MemoryStore, readJson, testConfig } from "../support/helpers";

const LAMP = {
  kind: "affiliate",
  title: "Desk lamp",
  url: "https://shop.example.com/lamp?ref=anna",
  details: "Warm light, three levels",
  code: "ANNA10",
  shown: true,
};
const PAGE = { handle: "@Anna.Daily", title: "Anna", bio: "Things I like", published: true };

describe("offers and the public link page", () => {
  let runtime: Runtime;
  let platform: Platform;
  let app: Hono;
  let ip: string;

  async function send(method: string, path: string, cookie: string, body?: unknown): Promise<Response> {
    return app.request(path, {
      method,
      headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function register(email: string): Promise<string> {
    const res: Response = await send("POST", "/api/auth/register", "", { email, password: "a password" });
    expect(res.status).toBe(200);
    return res.headers.get("set-cookie")!.split(";")[0]!;
  }
  async function personaOf(cookie: string): Promise<Container> {
    const { personaId } = await readJson<{ personaId: string }>(await send("GET", "/api/auth/status", cookie));
    return platform.personaContainer(personaId);
  }
  const view = async (cookie: string): Promise<OffersView> => readJson(await send("GET", "/api/offers", cookie));
  const addOffer = async (cookie: string, over: Partial<typeof LAMP> = {}): Promise<Offer> => {
    const res: Response = await send("POST", "/api/offers", cookie, { ...LAMP, ...over });
    expect(res.status).toBe(200);
    return readJson(res);
  };
  /** An approved picture and a post made of it. */
  async function draftPost(cookie: string): Promise<{ persona: Container; post: Publication }> {
    const persona: Container = await personaOf(cookie);
    const result = await persona.candidatesService.addDirectResult(new Uint8Array([1]), "jpg", {
      width: 1000,
      height: 1000,
    });
    await new ResultRepoImpl(runtime.database, persona.personaId).save({ ...result, status: ResultStatus.GOOD });
    return { persona, post: await persona.postsService.create([result.id]) };
  }

  beforeEach(async () => {
    const config = testConfig(mkdtempSync(join(tmpdir(), "aip-offers-")));
    ip = "203.0.113.7";
    runtime = {
      ...(await localRuntime(config, ":memory:")),
      media: new MemoryStore(),
      mailer: new MemoryMailer(),
      clientIp: () => ip,
      requestLimiter: null,
      userRequestLimiter: null,
    };
    platform = buildPlatform(config, runtime);
    app = makeApp(platform);
  });

  it("shows a published page to anybody, with what each link is, and counts views and clicks", async () => {
    const anna: string = await register("anna@example.com");
    const lamp: Offer = await addOffer(anna);
    await addOffer(anna, { title: "Hidden thing", shown: false });
    await send("PUT", "/api/link-page", anna, { ...PAGE, published: false });
    expect((await send("GET", "/p/anna.daily", "")).status).toBe(404);
    expect((await send("PUT", "/api/link-page", anna, PAGE)).status).toBe(200);

    const res: Response = await send("GET", "/p/Anna.Daily", "");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toContain("script-src 'self'");
    const page: string = await res.text();
    expect(page).toContain("Desk lamp");
    expect(page).toContain("https://shop.example.com/lamp?ref=anna");
    expect(page).toContain("ANNA10");
    expect(page).toContain("Affiliate link");
    expect(page).toContain("AI-generated character");
    expect(page).not.toContain("Hidden thing");
    expect(page).not.toMatch(/<script(?![^>]*src=)|style="/); // the policy would block anything inline

    expect((await send("POST", "/api/links/anna.daily/count", "")).status).toBe(204);
    await send("POST", "/api/links/anna.daily/count", "");
    await send("POST", `/api/links/anna.daily/count?offer=${lamp.id}`, "");
    await send("POST", "/api/links/anna.daily/count?offer=made-up", "");
    await send("POST", "/api/links/nobody/count", "");
    await send("POST", "/api/links/anna.daily/count", anna); // she looks at her own page
    const { days, offers } = await view(anna);
    expect(days).toMatchObject([{ views: 2, clicks: 1 }]);
    expect(offers.find((offer) => offer.id === lamp.id)).toMatchObject({ clicks: 1, posts: 0 });
  });

  it("escapes what the user typed, and answers in the visitor's language", async () => {
    const anna: string = await register("anna@example.com");
    await addOffer(anna, { title: "<script>alert(1)</script>", url: 'https://x.example/"onclick="a' });
    await send("PUT", "/api/link-page", anna, { ...PAGE, title: '"><img src=x>' });
    const page: string = await (
      await app.request("/p/anna.daily", { headers: { "Accept-Language": "vi-VN,vi;q=0.9" } })
    ).text();
    expect(page).not.toContain("<script>alert");
    expect(page).not.toContain("<img");
    expect(page).not.toContain('"onclick=');
    expect(page).toContain('lang="vi"');
    expect(page).toContain("Nhân vật do AI tạo ra");
  });

  it.each([
    "http://shop.example.com",
    "javascript:alert(1)",
    "https://user:pw@shop.example.com",
    "https://localhost/x",
    "https://10.0.0.1/",
    "shop.example.com",
  ])("refuses the link %s", async (url) => {
    const anna: string = await register("anna@example.com");
    expect((await send("POST", "/api/offers", anna, { ...LAMP, url })).status).toBe(400);
  });

  it("keeps the offers and numbers of two personas apart, and gives an address once", async () => {
    const anna: string = await register("anna@example.com");
    const bea: string = await register("bea@example.com");
    const lamp: Offer = await addOffer(anna);
    await send("PUT", "/api/link-page", anna, PAGE);
    expect((await send("PUT", "/api/link-page", bea, PAGE)).status).toBe(409);
    expect((await send("PUT", "/api/link-page", bea, { ...PAGE, handle: "bea" })).status).toBe(200);
    expect((await view(bea)).offers).toEqual([]);
    expect((await send("PUT", `/api/offers/${lamp.id}`, bea, LAMP)).status).toBe(404);
    expect((await send("DELETE", `/api/offers/${lamp.id}`, bea)).status).toBe(404);
    // An offer of somebody else's page does not count there.
    await send("POST", `/api/links/bea/count?offer=${lamp.id}`, "");
    expect((await view(anna)).days).toEqual([]);
    expect((await view(bea)).days).toEqual([]);
  });

  it("keeps one amount per month and currency", async () => {
    const anna: string = await register("anna@example.com");
    const lamp: Offer = await addOffer(anna);
    const earn = (body: unknown): Promise<Response> => send("PUT", `/api/offers/${lamp.id}/earnings`, anna, body);
    expect((await earn({ month: "2026-11", currency: "usd", amount: 10 })).status).toBe(200);
    await earn({ month: "2026-11", currency: "USD", amount: 12.34 });
    await earn({ month: "2026-12", currency: "VND", amount: 150000 });
    await earn({ month: "2026-10", currency: "USD", amount: 5 });
    await earn({ month: "2026-10", currency: "USD", amount: 0 });
    expect((await view(anna)).earnings).toEqual([
      { offerId: lamp.id, month: "2026-12", currency: "VND", amount: 15_000_000 },
      { offerId: lamp.id, month: "2026-11", currency: "USD", amount: 1234 },
    ]);
    for (const wrong of [
      { month: "2026-13", currency: "USD", amount: 1 },
      { month: "2026-12", currency: "US", amount: 1 },
      { month: "2026-12", currency: "USD", amount: -1 },
    ])
      expect((await earn(wrong)).status).toBe(400);
    await send("DELETE", `/api/offers/${lamp.id}`, anna);
    expect((await view(anna)).earnings).toEqual([]);
  });

  it("stops counting a network that sends too much, but still shows it the page", async () => {
    const anna: string = await register("anna@example.com");
    await send("PUT", "/api/link-page", anna, PAGE);
    for (let i: number = 0; i < 605; i++) await send("POST", "/api/links/anna.daily/count", "");
    expect((await view(anna)).days[0]?.views).toBe(600);
    expect((await send("GET", "/p/anna.daily", "")).status).toBe(200);
    ip = "198.51.100.1";
    await send("POST", "/api/links/anna.daily/count", "");
    expect((await view(anna)).days[0]?.views).toBe(601);
  });

  it("a post that promotes an offer says so, and warns while followers cannot reach it", async () => {
    const anna: string = await register("anna@example.com");
    const lamp: Offer = await addOffer(anna);
    const { persona, post } = await draftPost(anna);
    expect(post).toMatchObject({ aiLabel: true, paidPartnership: false, offerId: null });
    const { postsService: posts } = persona;
    await posts.update(post.id, { caption: "Evening light" });
    const promoted: Publication = await posts.update(post.id, { offerId: lamp.id });
    expect(promoted).toMatchObject({ caption: "#ad Evening light", paidPartnership: false, offerId: lamp.id });
    const issues = async (): Promise<string> => (await posts.check(post.id)).map(({ text }) => text).join("\n");
    expect(await issues()).toContain("Followers cannot open this offer yet");
    await persona.offersService.savePage(PAGE);
    expect(await issues()).not.toContain("Followers cannot open this offer yet");
    await posts.update(post.id, { caption: "Evening light in Hanoi, no loads" });
    expect(await issues()).toContain("does not say so");
    await posts.update(post.id, { hashtags: ["quangcao"] });
    expect(await issues()).not.toContain("does not say so");

    const sponsor: Offer = await persona.offersService.create({ ...LAMP, kind: OfferKind.SPONSORED });
    expect((await posts.update(post.id, { offerId: sponsor.id })).paidPartnership).toBe(true);
    expect((await posts.update(post.id, { paidPartnership: false })).paidPartnership).toBe(false); // the user decides
    const own: Offer = await persona.offersService.create({ ...LAMP, kind: OfferKind.OWN });
    expect((await posts.update(post.id, { offerId: own.id, caption: "My course" })).caption).toBe("My course");
    await expect(posts.update(post.id, { offerId: "gone" })).rejects.toThrow("no longer exists");
  });
});
