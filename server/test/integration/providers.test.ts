import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { beforeAll, describe, expect, it } from "vitest";
import { makeApp } from "@/app/app";
import { localRuntime } from "@/app/container";
import type { FeatureView } from "@/app/feature-view";
import { buildPlatform, type Platform } from "@/app/platform";
import type { InboxChannel, InboxMessage } from "@/modules/inbox";
import type { AnalyticsSource } from "@/modules/publishing";
import type { TextAi } from "@/modules/shared/domain/port/text-ai";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { Plugin } from "@/plugins/plugin";
import { fakePlugin } from "../support/fake-plugin";
import { FakePublisher, MemoryMailer, MemoryStore, readJson, testConfig } from "../support/helpers";

type Session = { cookie: string; personaId: string };

/** A network this app has never heard of: nothing in the core names it. */
const analytics = (connected: boolean): AnalyticsSource => ({
  platform: "moonbook",
  name: "Moonbook",
  ready: async () => connected,
  page: async () => ({
    posts: [{ id: "mb-1", title: "Hello", url: null, thumbnail: null, publishedAt: 1, counts: { views: 7 } }],
    next: null,
  }),
});
const message: InboxMessage = {
  platform: "moonbook",
  kind: "comment",
  externalId: "c1",
  parentId: null,
  postId: "mb-1",
  permalink: null,
  author: "fan",
  text: "Where is this?",
  at: Date.now(),
  answered: false,
};
const inbox = (connected: boolean): InboxChannel => ({
  platform: "moonbook",
  name: "Moonbook",
  canReply: true,
  canHide: false,
  ready: async () => connected,
  owns: () => false,
  recent: async () => ({ messages: [message], own: [] }),
  reply: async () => "r1",
  hide: async () => undefined,
  fill: async () => null,
});
const writer = (reply: string): TextAi => ({
  listModels: async () => [],
  json: <T>() => Promise.resolve({ reply } as T),
});
const plugins: Plugin[] = [
  fakePlugin("moonbook", ["publish", "analytics", "inbox"], (connected) => {
    const publisher: FakePublisher = new FakePublisher("moonbook");
    publisher.connected = connected;
    return { publishers: [publisher], analytics: [analytics(connected)], inbox: [inbox(connected)] };
  }),
  fakePlugin("alpha", ["text-ai"], { textAi: writer("from alpha") }),
  fakePlugin("beta", ["text-ai"], { textAi: writer("from beta") }),
];

describe("providers the core has never heard of", () => {
  let platform: Platform;
  let app: Hono;
  let alice: Session;
  let bob: Session;

  const send = (path: string, method: string, body: unknown, { cookie }: Session): Promise<Response> | Response =>
    app.request(path, { method, body: JSON.stringify(body), headers: { "Content-Type": "application/json", cookie } });
  const get = async <T = JsonObject>(path: string, { cookie }: Session): Promise<T> =>
    readJson<T>(await app.request(path, { headers: { cookie } }));
  const feature = async (id: string, session: Session): Promise<FeatureView | undefined> =>
    (await get<FeatureView[]>("/api/features", session)).find((view) => view.id === id);
  async function register(email: string): Promise<Session> {
    const res: Response = await app.request("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password: "correct horse" }),
      headers: { "Content-Type": "application/json" },
    });
    const cookie: string = res.headers.get("set-cookie")?.split(";")[0] ?? "";
    const session = await platform.accountService.session(cookie.split("=")[1]);
    return { cookie, personaId: session?.personaId ?? "" };
  }

  beforeAll(async () => {
    const config = testConfig(mkdtempSync(join(tmpdir(), "aip-providers-")));
    platform = buildPlatform(config, {
      ...(await localRuntime(config, ":memory:")),
      media: new MemoryStore("https://media.test"),
      mailer: new MemoryMailer(),
      plugins,
    });
    app = makeApp(platform);
    alice = await register("alice@example.com");
    bob = await register("bob@example.com");
  });

  it("nothing connected: every feature says so, and the network cannot be refreshed", async () => {
    const views: FeatureView[] = await get("/api/features", alice);
    expect(views.map((view) => [view.id, view.state])).toEqual([
      ["text-ai", "not_connected"],
      ["image-ai", "not_connected"],
      ["video-ai", "not_connected"],
      ["trends", "not_connected"],
      ["publish", "not_connected"],
      ["analytics", "not_connected"],
      ["inbox", "not_connected"],
    ]);
    const refused: Response = await send("/api/sources/refresh", "POST", {}, alice);
    expect(refused.status).not.toBe(500);
  });

  it("one key connects it: analytics, comments and publishing work without a change in the core", async () => {
    expect((await send("/api/keys/MOONBOOK_API_KEY", "PUT", { value: "k" }, alice)).status).toBe(200);
    expect(await feature("publish", alice)).toMatchObject({
      state: "ready",
      networks: [{ id: "moonbook", name: "Moonbook", connected: true }],
    });

    expect((await send("/api/analytics/moonbook/refresh", "POST", {}, alice)).status).toBe(200);
    expect(await get("/api/analytics/moonbook", alice)).toMatchObject({
      posts: [{ id: "mb-1", counts: { views: 7 } }],
    });
    expect((await send("/api/analytics/instagram/refresh", "POST", {}, alice)).status).toBe(404);

    expect((await send("/api/inbox/sync", "POST", {}, alice)).status).toBe(200);
    expect(await get("/api/inbox", alice)).toMatchObject({
      items: [{ id: "moonbook:c1", platform: "moonbook" }],
      channels: [{ platform: "moonbook", name: "Moonbook" }],
    });
    // Bob connected nothing, so nothing of this is his.
    expect(await feature("publish", bob)).toMatchObject({ state: "not_connected" });
    expect(await get("/api/inbox", bob)).toMatchObject({ items: [], channels: [] });
  });

  it("the customer picks the text AI; the choice is the persona's own and can go back to automatic", async () => {
    const draft = async (session: Session): Promise<Response> =>
      send("/api/inbox/moonbook:c1/draft", "POST", {}, session);
    expect((await draft(alice)).status).toBe(503);
    await send("/api/keys/ALPHA_API_KEY", "PUT", { value: "a" }, alice);
    await send("/api/keys/BETA_API_KEY", "PUT", { value: "b" }, alice);
    expect(await readJson(await draft(alice))).toMatchObject({ draft: "from alpha" });

    expect((await send("/api/features/text-ai", "PUT", { providers: ["beta"] }, alice)).status).toBe(200);
    expect(await readJson(await draft(alice))).toMatchObject({ draft: "from beta" });
    expect(await feature("text-ai", alice)).toMatchObject({ chosen: true, state: "ready" });
    expect(await feature("text-ai", bob)).toMatchObject({ chosen: false });

    expect((await send("/api/features/text-ai", "PUT", { providers: null }, alice)).status).toBe(200);
    expect(await readJson(await draft(alice))).toMatchObject({ draft: "from alpha" });
  });

  it("refuses choices that make no sense", async () => {
    const put = async (id: string, providers: unknown): Promise<number> =>
      (await send(`/api/features/${id}`, "PUT", { providers }, alice)).status;
    expect(await put("text-ai", ["alpha", "beta"])).toBe(400);
    expect(await put("text-ai", ["moonbook"])).toBe(400);
    expect(await put("publish", [])).toBe(400);
    expect(await put("text-ai", "alpha")).toBe(400);
    expect(await put("nope", null)).toBe(404);
  });
});
