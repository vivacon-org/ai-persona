import { createHmac } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeApp } from "@/app/app";
import { localRuntime } from "@/app/container";
import { buildPlatform, type Platform } from "@/app/platform";
import type { Runtime } from "@/app/runtime";
import { buildInboxModule, triage, type InboxChannel, type InboxItem, type InboxMessage } from "@/modules/inbox";
import { buildOffersModule, OfferKind, type OffersService } from "@/modules/offers";
import type { SocialOAuth } from "@/modules/settings/infra/client/social-oauth";
import { SettingsRepoImpl } from "@/modules/settings/infra/persistence/settings-repo-impl";
import { MetaClientImpl } from "@/plugins/meta/meta-client-impl";
import { MetaError } from "@/plugins/meta/meta-error";
import type { Log } from "@/modules/shared/domain/port/logger";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { TextAi } from "@/modules/shared/domain/port/text-ai";
import { FacebookInboxChannel } from "@/plugins/meta/facebook-inbox-channel";
import { InstagramInboxChannel } from "@/plugins/meta/instagram-inbox-channel";
import { readJson, testConfig } from "../support/helpers";
import { socialOAuth } from "../support/social-oauth";

const APP_SECRET: string = "meta-app-secret";
const VERIFY: string = "verify-me";
const silent: Log = { info: () => undefined, warn: () => undefined, error: () => undefined } as unknown as Log;

function configured(prefix: string): Config {
  const config: Config = testConfig(mkdtempSync(join(tmpdir(), prefix)));
  config.socialOAuth.meta = { clientId: "app", clientSecret: APP_SECRET, redirectUri: "https://app.test/cb" };
  config.webhooks.meta = { verifyToken: VERIFY };
  return config;
}

function comment(id: string, text: string, extra: JsonObject = {}): JsonObject {
  return {
    field: "comments",
    value: { comment_id: id, text, from: { id: "fan", username: "fan" }, media: { id: "post-1" }, ...extra },
  };
}

function instagram(accountId: string, ...changes: JsonObject[]): string {
  return JSON.stringify({
    object: "instagram",
    entry: [{ id: accountId, time: Math.floor(Date.now() / 1000), changes }],
  });
}

describe("webhooks: POST /api/webhooks/meta", () => {
  let runtime: Runtime;
  let platform: Platform;
  let app: Hono;
  let alice: { cookie: string; personaId: string };
  let bob: { cookie: string; personaId: string };

  async function register(email: string, igUserId: string): Promise<{ cookie: string; personaId: string }> {
    const headers = { "Content-Type": "application/json" };
    const res: Response = await app.request("/api/auth/register", {
      method: "POST",
      headers,
      body: JSON.stringify({ email, password: "long password" }),
    });
    const cookie: string = res.headers.get("set-cookie")?.split(";")[0] ?? "";
    for (const [name, value] of Object.entries({
      META_ACCESS_TOKEN: "token",
      META_IG_USER_ID: igUserId,
      META_PAGE_ID: "page-" + igUserId,
    }))
      expect(
        (
          await app.request("/api/keys/" + name, {
            method: "PUT",
            headers: { ...headers, cookie },
            body: JSON.stringify({ value }),
          })
        ).status,
      ).toBe(200);
    return { cookie, personaId: (await platform.accountService.session(cookie.split("=")[1]))!.personaId };
  }
  const link = (personaId: string, accountId: string): Promise<void> =>
    runtime.database.run(
      "INSERT INTO webhook_accounts (persona_id, plugin_id, account_id, live, updated_at) VALUES (?, 'meta', ?, 1, 0)",
      personaId,
      accountId,
    );
  const push = (body: string, secret: string = APP_SECRET): Promise<Response> | Response =>
    app.request("/api/webhooks/meta", {
      method: "POST",
      body,
      headers: { "X-Hub-Signature-256": "sha256=" + createHmac("sha256", secret).update(body).digest("hex") },
    });
  const inbox = async (cookie: string, view: string = "open"): Promise<InboxItem[]> =>
    (await readJson<{ items: InboxItem[] }>(await app.request("/api/inbox?view=" + view, { headers: { cookie } })))
      .items;

  beforeEach(async () => {
    const config: Config = configured("aip-webhook-");
    runtime = await localRuntime(config, ":memory:");
    platform = buildPlatform(config, runtime);
    app = makeApp(platform);
    alice = await register("alice@example.com", "ig-alice");
    bob = await register("bob@example.com", "ig-bob");
    await link(alice.personaId, "ig-alice");
    await link(alice.personaId, "page-ig-alice");
  });

  it("answers Meta's handshake only with the right verify token", async () => {
    const ask = (token: string): Promise<Response> | Response =>
      app.request(`/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=12345`);
    expect(await (await ask(VERIFY)).text()).toBe("12345");
    expect((await ask("wrong")).status).toBe(403);
    expect((await app.request("/api/webhooks/youtube")).status).toBe(404);
  });

  it("does not exist while the operator has not set it up", async () => {
    const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-webhook-off-")));
    const off: Hono = makeApp(buildPlatform(config, await localRuntime(config, ":memory:")));
    expect((await off.request("/api/webhooks/meta", { method: "POST", body: "{}" })).status).toBe(404);
  });

  it("refuses a body that is unsigned or signed with another secret, and saves nothing", async () => {
    const body: string = instagram("ig-alice", comment("c1", "hi"));
    expect((await push(body, "other-secret")).status).toBe(403);
    expect((await app.request("/api/webhooks/meta", { method: "POST", body })).status).toBe(403);
    expect(await inbox(alice.cookie)).toEqual([]);
  });

  it("puts a comment in the inbox of the persona that linked the account, once, and in no other", async () => {
    const body: string = instagram("ig-alice", comment("c1", "How much is this?"));
    expect((await push(body)).status).toBe(200);
    expect((await push(body)).status).toBe(200);
    expect(await inbox(alice.cookie)).toMatchObject([
      { id: "instagram:c1", author: "fan", text: "How much is this?", intent: "lead", status: "open" },
    ]);
    expect(await inbox(bob.cookie)).toEqual([]);
    expect(await readJson(await app.request("/api/counts", { headers: { cookie: alice.cookie } }))).toMatchObject({
      inbox: 1,
    });
  });

  it("gives nothing to a persona that only typed the account id, or that connected another account since", async () => {
    // Bob types Alice's id in Settings: no OAuth link, so no row in webhook_accounts.
    await app.request("/api/keys/META_IG_USER_ID", {
      method: "PUT",
      headers: { "Content-Type": "application/json", cookie: bob.cookie },
      body: JSON.stringify({ value: "ig-alice" }),
    });
    // A row left from an account Alice no longer uses.
    await link(alice.personaId, "ig-old");
    await push(instagram("ig-alice", comment("c1", "hi")));
    await push(instagram("ig-old", comment("c2", "hi")));
    expect(await inbox(bob.cookie)).toEqual([]);
    expect((await inbox(alice.cookie)).map((item) => item.id)).toEqual(["instagram:c1"]);
  });

  it("reads a list of values in one change", async () => {
    const [first, second] = [comment("c1", "one"), comment("c2", "two")];
    await push(instagram("ig-alice", { field: "comments", value: [first.value!, second.value!] }));
    expect((await inbox(alice.cookie)).map((item) => item.text).sort()).toEqual(["one", "two"]);
  });

  it("ignores events while the persona has the integration turned off", async () => {
    await app.request("/api/integrations/meta", {
      method: "PUT",
      headers: { "Content-Type": "application/json", cookie: alice.cookie },
      body: JSON.stringify({ enabled: false }),
    });
    expect((await push(instagram("ig-alice", comment("c1", "hi")))).status).toBe(200);
    const row = await runtime.database.get("SELECT COUNT(*) AS n FROM inbox_items");
    expect(row?.n).toBe(0);
  });

  it("closes a comment the account answered in the Instagram app, and never lists the answer", async () => {
    await push(instagram("ig-alice", comment("c1", "hi")));
    await push(instagram("ig-alice", comment("r1", "thanks!", { parent_id: "c1", from: { id: "ig-alice" } })));
    expect(await inbox(alice.cookie)).toEqual([]);
    expect((await inbox(alice.cookie, "done")).map((item) => item.id)).toEqual(["instagram:c1"]);
  });

  it("follows Facebook Page comments: added, edited, removed; a like is not a comment", async () => {
    const page = (value: JsonObject): string =>
      JSON.stringify({ object: "page", entry: [{ id: "page-ig-alice", changes: [{ field: "feed", value }] }] });
    const base: JsonObject = {
      item: "comment",
      comment_id: "p_1",
      post_id: "p",
      parent_id: "p",
      created_time: Math.floor(Date.now() / 1000),
      from: { id: "u1", name: "Fan" },
    };
    await push(page({ ...base, verb: "add", message: "first" }));
    await push(page({ ...base, verb: "edited", message: "second" }));
    await push(page({ ...base, item: "reaction", verb: "add" }));
    expect(await inbox(alice.cookie)).toMatchObject([
      { id: "facebook:p_1", parentId: null, author: "Fan", text: "second" },
    ]);
    await push(page({ ...base, verb: "remove" }));
    expect(await inbox(alice.cookie)).toEqual([]);
  });

  it("asks Meta to send the events again when they could not be saved", async () => {
    const container = await platform.personaContainer(alice.personaId);
    vi.spyOn(container.inboxService, "receive").mockRejectedValueOnce(new Error("database is busy"));
    const body: string = instagram("ig-alice", comment("c1", "hi"));
    expect((await push(body)).status).toBe(500);
    expect((await push(body)).status).toBe(200);
    expect(await inbox(alice.cookie)).toHaveLength(1);
  });
});

describe("inbox: replies", () => {
  const message: InboxMessage = {
    platform: "instagram",
    kind: "comment",
    externalId: "c1",
    parentId: null,
    postId: "post-1",
    permalink: null,
    author: "fan",
    text: "Where is this?",
    at: Date.now(),
    answered: false,
  };
  let offersService: OffersService;
  async function setup(channel: Partial<InboxChannel>, answer: TextAi["json"] = async () => ({}) as never) {
    const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-inbox-")));
    const { database } = await localRuntime(config, ":memory:");
    const fake: InboxChannel = {
      platform: "instagram",
      name: "Instagram",
      canReply: true,
      canHide: true,
      ready: async () => true,
      owns: (accountId) => accountId === "me",
      recent: async () => ({ messages: [message], own: [] }),
      reply: async () => "reply-1",
      hide: async () => undefined,
      fill: async () => null,
      ...channel,
    };
    ({ offersService } = buildOffersModule({
      database,
      personaId: "owner",
      offerUsage: { publishedPosts: async () => new Map() },
      clock: { now: () => Date.now() },
    }));
    const { inboxService } = buildInboxModule({
      database,
      personaId: "owner",
      channels: [fake],
      textAi: { listModels: async () => [], json: answer } as unknown as TextAi,
      characterProvider: { profile: async () => "Celine", look: async () => "", characterName: async () => "Celine" },
      offersService,
      clock: { now: () => Date.now() },
    });
    return inboxService;
  }

  it("sends one reply even when Send is pressed twice, and keeps it through the next sync", async () => {
    const reply = vi.fn<InboxChannel["reply"]>(async () => "reply-1");
    const inboxService = await setup({ reply });
    await inboxService.sync(silent);
    const results = await Promise.allSettled([
      inboxService.reply("instagram:c1", "Lisbon!"),
      inboxService.reply("instagram:c1", "Lisbon!"),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(reply).toHaveBeenCalledTimes(1);
    await inboxService.sync(silent);
    expect(await inboxService.list("open")).toEqual([]);
    expect(await inboxService.list("done")).toMatchObject([{ replyText: "Lisbon!", replyId: "reply-1" }]);
  });

  it("never lists its own reply, whether the event about it comes before or after Meta's answer", async () => {
    const echo = {
      type: "message",
      message: { ...message, externalId: "reply-1", parentId: "c1", author: "celine" },
    } as const;
    const inboxService = await setup({
      reply: async () => {
        await inboxService.receive("me", [echo]);
        return "reply-1";
      },
    });
    await inboxService.sync(silent);
    await inboxService.reply("instagram:c1", "Lisbon!");
    expect(await inboxService.list("open")).toEqual([]);
    await inboxService.receive("me", [echo]);
    expect(await inboxService.list("open")).toEqual([]);
  });

  it("removes at the next sync what the account wrote in the network's own app", async () => {
    const inboxService = await setup({ recent: async () => ({ messages: [], own: ["own-1"] }) });
    await inboxService.receive("me", [{ type: "message", message: { ...message, externalId: "own-1" } }]);
    expect(await inboxService.list("open")).toHaveLength(1);
    await inboxService.sync(silent);
    expect(await inboxService.list("open")).toEqual([]);
  });

  it("keeps the text and the reason when a reply fails", async () => {
    const inboxService = await setup({
      reply: async () => {
        throw new MetaError("Missing permission");
      },
    });
    await inboxService.sync(silent);
    await expect(inboxService.reply("instagram:c1", "Lisbon!")).rejects.toThrow("Missing permission");
    expect(await inboxService.list("open")).toMatchObject([
      { status: "open", draft: "Lisbon!", error: "Missing permission" },
    ]);
  });

  it("refuses an empty reply, a too long one, and a network that can only be read", async () => {
    const inboxService = await setup({ canReply: false });
    await inboxService.sync(silent);
    await expect(inboxService.reply("instagram:c1", "  ")).rejects.toThrow(/Write a reply/);
    await expect(inboxService.reply("instagram:c1", "x".repeat(1001))).rejects.toThrow(/Too long/);
    await expect(inboxService.reply("instagram:c1", "hi")).rejects.toThrow(/only read/);
  });

  it("drafts with the AI without sending anything", async () => {
    const reply = vi.fn<InboxChannel["reply"]>();
    const inboxService = await setup({ reply }, async () => ({ reply: "It's Lisbon ☀️" }) as never);
    await inboxService.sync(silent);
    expect(await inboxService.draft("instagram:c1")).toMatchObject({ draft: "It's Lisbon ☀️", status: "open" });
    expect(reply).not.toHaveBeenCalled();
  });

  it("tells the AI about offers only while visitors can open them", async () => {
    const texts: string[] = [];
    const inboxService = await setup({}, async (request) => {
      texts.push(request.text);
      return { reply: "It is on the page in my bio (ad)" } as never;
    });
    await inboxService.sync(silent);
    const lamp = { kind: OfferKind.AFFILIATE, url: "https://shop.example.com/lamp", code: "", shown: true };
    await offersService.create({ ...lamp, title: "Desk lamp", details: "Warm light" });
    await offersService.create({ ...lamp, title: "Secret thing", details: "", shown: false });
    await inboxService.draft("instagram:c1");
    await offersService.savePage({ handle: "celine", title: "Celine", bio: "", published: true });
    await inboxService.draft("instagram:c1");
    expect(texts[0]).not.toContain("Desk lamp");
    expect(texts[1]).toContain("- Desk lamp (Warm light) [affiliate or paid]");
    expect(texts[1]).not.toContain("Secret thing");
    expect(texts[1]).not.toContain("https://shop.example.com");
  });

  it("fills in a mention that came as an id only, and one network failing does not lose it", async () => {
    const inboxService = await setup({
      recent: async () => {
        throw new Error("rate limited");
      },
      fill: async () => ({ text: "look @celine", author: "friend", permalink: "https://example.test/p" }),
    });
    await inboxService.receive("me", [
      { type: "message", message: { ...message, kind: "mention", text: "", author: null } },
    ]);
    expect(await inboxService.sync(silent)).toEqual({
      failed: [{ platform: "instagram", message: "rate limited" }],
    });
    expect(await inboxService.list("open")).toMatchObject([
      { kind: "mention", text: "look @celine", author: "friend" },
    ]);
  });

  it("hides, dismisses and reopens", async () => {
    const hide = vi.fn<InboxChannel["hide"]>(async () => undefined);
    const inboxService = await setup({ hide });
    await inboxService.sync(silent);
    expect((await inboxService.setStatus("instagram:c1", "done")).status).toBe("done");
    expect((await inboxService.setStatus("instagram:c1", "open")).status).toBe("open");
    expect((await inboxService.hide("instagram:c1")).status).toBe("hidden");
    expect(hide).toHaveBeenCalledTimes(1);
    await expect(inboxService.setStatus("instagram:c1", "done")).rejects.toThrow(/changed/);
  });
});

describe("inbox: Meta channels", () => {
  const now: string = new Date().toISOString();
  function client(answers: (url: URL, init: RequestInit | undefined) => JsonObject) {
    const calls: { url: URL; init: RequestInit | undefined }[] = [];
    const metaClient = new MetaClientImpl("token", "me", "v26.0", async (input, init) => {
      const url: URL = new URL(String(input));
      calls.push({ url, init });
      return Response.json(answers(url, init));
    });
    return { metaClient, calls };
  }

  it("reads Instagram comments and replies, marks answered ones, and answers under the top comment", async () => {
    const { metaClient, calls } = client((_url, init) =>
      init?.method === "POST"
        ? { id: "new-reply" }
        : {
            data: [
              {
                id: "post-1",
                permalink: "https://instagram.test/p/1",
                username: "celine",
                comments: {
                  data: [
                    { id: "c1", text: "wow", timestamp: now, username: "fan" },
                    {
                      id: "c2",
                      text: "where?",
                      timestamp: now,
                      username: "other",
                      replies: {
                        data: [
                          { id: "r1", text: "Lisbon", timestamp: now, username: "celine" },
                          { id: "r2", text: "thanks", timestamp: now, username: "other" },
                        ],
                      },
                    },
                  ],
                },
              },
            ],
          },
    );
    const channel: InstagramInboxChannel = new InstagramInboxChannel(metaClient);
    const { messages, own } = await channel.recent();
    expect(own).toEqual(["r1"]);
    expect(messages.map(({ externalId, parentId, answered }) => [externalId, parentId, answered])).toEqual([
      ["c1", null, false],
      ["c2", null, true],
      ["r2", "c2", false],
    ]);
    const item = { ...messages[2]!, id: "instagram:r2" } as unknown as InboxItem;
    expect(await channel.reply(item, "any time")).toBe("new-reply");
    expect(calls.at(-1)?.url.pathname).toMatch(/\/c2\/replies$/);
    expect(String(calls.at(-1)?.init?.body) + calls.at(-1)?.url.search).toMatch(/any(\+|%20| )time/);
  });

  it("answers Facebook comments as the Page", async () => {
    const { metaClient, calls } = client((url, init) =>
      init?.method === "POST"
        ? { id: "fb-reply" }
        : url.searchParams.get("fields") === "access_token"
          ? { access_token: "page-token" }
          : { data: [] },
    );
    const channel: FacebookInboxChannel = new FacebookInboxChannel(metaClient, "page-1");
    expect(await channel.recent()).toEqual({ messages: [], own: [] });
    const item = { externalId: "p_1", parentId: null, kind: "comment" } as unknown as InboxItem;
    expect(await channel.reply(item, "hello")).toBe("fb-reply");
    expect(calls.filter((call) => call.url.searchParams.get("fields") === "access_token")).toHaveLength(1);
    expect(calls.at(-1)?.url.pathname).toMatch(/\/p_1\/comments$/);
  });
});

describe("webhook subscription when a Page is linked", () => {
  it("asks for the inbox permissions, subscribes the Page, and forgets it on Disconnect", async () => {
    const config: Config = configured("aip-subscribe-");
    const { database } = await localRuntime(config, ":memory:");
    const replace = vi.fn(async () => undefined);
    let subscribed: boolean = true;
    const requests: string[] = [];
    const fetcher: typeof fetch = async (input, init) => {
      const url: string = String(input);
      requests.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);
      if (url.includes("oauth/access_token")) return Response.json({ access_token: "user", expires_in: 5_184_000 });
      if (url.includes("subscribed_apps"))
        return subscribed ? Response.json({ success: true }) : Response.json({ error: { code: 200 } }, { status: 403 });
      return Response.json({
        data: [
          {
            id: "p1",
            name: "Page",
            access_token: "page-token",
            instagram_business_account: { id: "ig1", username: "me" },
          },
        ],
      });
    };
    const oauth: SocialOAuth = socialOAuth(new SettingsRepoImpl(database, "owner"), config, fetcher, {
      personaKeys: { update: async () => undefined },
      webhookAccounts: { replace },
    });
    expect(new URL(await oauth.authorize("meta", "s")).searchParams.get("scope")).toContain(
      "instagram_manage_comments",
    );
    await oauth.connect("meta", "code", "s");
    expect(requests.at(-1)).toMatch(/^POST .*\/p1\/subscribed_apps$/);
    expect(replace).toHaveBeenLastCalledWith("meta", ["p1", "ig1"], true);
    // Refused (permission not granted): the link still works, the inbox falls back to the hourly check.
    subscribed = false;
    await oauth.selectAccount("meta", "p1");
    expect(replace).toHaveBeenLastCalledWith("meta", ["p1", "ig1"], false);
    await oauth.disconnect("meta");
    expect(replace).toHaveBeenLastCalledWith("meta", [], false);
  });
});

describe("triage", () => {
  it.each([
    ["How much is it?", "lead"],
    ["cái này giá bao nhiêu vậy", "lead"],
    ["Where was this taken?", "question"],
    ["ảnh này chụp ở đâu", "question"],
    ["Get followers now https://spam.test", "spam"],
    ["So pretty 😍", "other"],
    ["đẹp quá", "other"],
  ])("%s → %s", (text, intent) => {
    expect(triage(text)).toBe(intent);
  });
});
