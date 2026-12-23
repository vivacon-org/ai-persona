import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { MemoryRequestLimiter } from "@/app/memory-request-limiter";
import { refuseBusyUser, refuseFlood, REQUEST_LIMIT, USER_REQUEST_LIMIT } from "@/app/request-limit";

it("refuses a network over its limit, and no other one, until the next period", async () => {
  let now: number = 0;
  const limiter: MemoryRequestLimiter = new MemoryRequestLimiter(3, 60_000, () => now);
  const status = async (ip: string | null, path: string = "/api/today"): Promise<number> =>
    (await refuseFlood(limiter, ip, path))?.status ?? 200;
  for (let i: number = 0; i < 3; i++) expect(await status("203.0.113.9")).toBe(200);
  expect(await status("203.0.113.9")).toBe(429);
  expect(await status("203.0.113.9", "/pub/results/a.jpg")).toBe(429);
  expect(await status("203.0.113.9", "/api/webhooks/meta")).toBe(200);
  expect(await status("203.0.113.10")).toBe(200);
  now = 60_000;
  expect(await status("203.0.113.9")).toBe(200);
});

it("counts a whole IPv6 network as one, and never this computer or an unknown address", async () => {
  const limiter: MemoryRequestLimiter = new MemoryRequestLimiter(1, 60_000, () => 0);
  expect(await refuseFlood(limiter, "2001:db8:1:2::1", "/")).toBeNull();
  const refused: Response | null = await refuseFlood(limiter, "2001:db8:1:2::2", "/");
  expect([refused?.status, refused?.headers.get("retry-after")]).toEqual([429, "60"]);
  for (let i: number = 0; i < 3; i++)
    for (const ip of ["127.0.0.1", null]) expect(await refuseFlood(limiter, ip, "/")).toBeNull();
});

it("counts API requests per login, and per network without one, but no files and no webhooks", async () => {
  const limiter: MemoryRequestLimiter = new MemoryRequestLimiter(2, 60_000, () => 0);
  const status = async (token: string | undefined, path: string = "/api/today", method: string = "GET") =>
    (await refuseBusyUser(limiter, token, "203.0.113.9", method, path))?.status ?? 200;
  for (const path of [
    "/media/a.jpg",
    "/api/webhooks/meta",
    "/api/watermark/items/1/thumb",
    "/api/watermark/media/1/after",
  ])
    for (let i: number = 0; i < 3; i++) expect(await status("phone", path)).toBe(200);
  expect([await status("phone"), await status("phone", "/api/storage/delete", "POST"), await status("phone")]).toEqual([
    200, 200, 429,
  ]);
  expect(await status("phone", "/api/watermark/items/1/thumb", "DELETE")).toBe(429);
  expect(await status("laptop")).toBe(200);
  // No cookie, or one that is no token of ours: the network.
  expect([await status(undefined), await status("x".repeat(201)), await status(undefined)]).toEqual([200, 200, 429]);
});

it("has the same numbers on Cloudflare (wrangler.jsonc)", () => {
  const config: string = readFileSync(resolve(import.meta.dirname, "../../wrangler.jsonc"), "utf8");
  for (const [name, limit] of [
    ["REQUEST_LIMITER", REQUEST_LIMIT],
    ["USER_REQUEST_LIMITER", USER_REQUEST_LIMIT],
  ] as const) {
    const found: RegExpExecArray | null = new RegExp(`"${name}".*"limit": (\\d+), "period": (\\d+)`).exec(config);
    expect(found?.slice(1).map(Number)).toEqual([limit.requests, limit.periodSeconds]);
  }
});
