import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Miniflare, type Response as MiniflareResponse } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { D1Database } from "@cloudflare/workers-types";
import { CloudflareD1Provider } from "@/modules/shared/infra/persistence/cloudflare-d1-provider.ts";
import { loadMigrations } from "@/modules/shared/infra/persistence/sqlite-provider";
import { PASSWORD_ROUNDS } from "@/modules/shared/infra/config/secrets";
import { CandidateRepoImpl } from "@/modules/studio";
import { PublicationRepoImpl, type PublicationRepo } from "@/modules/publishing";
import { PublicationStatus, type Publication } from "@/modules/publishing";
import type { Candidate } from "@/modules/studio";
import { buildAccountsModule, LogMailer } from "@/modules/accounts";
import { AppLogger } from "@/modules/shared/infra/logging/app-logger";
import type { Platform, PublishMode, PublicationFormat, PlatformResult } from "@/modules/publishing/index";
import { WORKER_PATHS } from "@/worker/worker-paths";

// The real Worker bundle (npm run test:worker builds it like a deploy) in workerd, with local D1, KV and a queue.
// This checks what the Node tests cannot: D1's SQL, KV, the cron and queue handlers, and the migration files on D1.
// Nothing leaves this machine: every outside request (Meta, Gemini) is recorded and answered with 599.

const WEB: string = join(import.meta.dirname, "../../..");
const SECRET = "worker-test-secret";
const outbound: string[] = [];
/** The Worker's console lines (Workers Logs in production), parsed when they are JSON. */
const consoleLines: JsonObject[] = [];
let mf: Miniflare;
let db: D1Database;
let cookie: string = "";

const call: (path: string, init?: RequestInit) => Promise<MiniflareResponse> = (path: string, init: RequestInit = {}) =>
  mf.dispatchFetch("https://app.test" + path, {
    ...init,
    headers: { cookie, "Content-Type": "application/json", ...(init.headers as Record<string, string>) },
  } as never);
const logs: () => Promise<{ level: string; msg: string }[]> = async () =>
  (await db.prepare("SELECT level, msg FROM logs ORDER BY at, msg").all()).results as { level: string; msg: string }[];

/** What an authenticator app shows for a base32 secret now. */
function totp(secret: string): string {
  const bits: string = [...secret]
    .map((char) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(char).toString(2).padStart(5, "0"))
    .join("");
  const counter: Buffer = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const key: Buffer = Buffer.from(bits.match(/.{8}/g)!.map((byte) => Number.parseInt(byte, 2)));
  const mac: Buffer = createHmac("sha1", key).update(counter).digest();
  return String((mac.readUInt32BE(mac[19]! & 0xf) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

beforeAll(async () => {
  const text: (value: string) => { type: "text"; value: string } = (value: string) => ({
    type: "text" as const,
    value,
  });
  mf = new Miniflare({
    handleStructuredLogs: (log) => {
      try {
        consoleLines.push(JSON.parse(log.message));
      } catch {
        // not one of our JSON lines
      }
    },
    workers: [
      {
        config: {
          name: "ai-persona",
          compatibilityDate: "2026-12-01",
          compatibilityFlags: ["nodejs_compat"],
          manifest: {
            mainModule: "index.js",
            modules: {
              "index.js": {
                type: "esm",
                contents: readFileSync(join(WEB, "server/.wrangler/test-build/index.js"), "utf8"),
              },
            },
          },
          assets: {
            directory: join(WEB, "client/dist"),
            notFoundHandling: "single-page-application",
            hasUserWorker: true,
            runWorkerFirst: WORKER_PATHS.map((path) => path + "*"),
          },
          env: {
            DB: { type: "d1", id: "test-db" },
            MEDIA_KV: { type: "kv", id: "test-media" }, // as deployed (wrangler.jsonc); R2 (MEDIA) works the same way
            FETCH_QUEUE: { type: "queue", name: "ai-persona-fetch" }, // no consumer: the test hands messages to the queue handler itself
            ASSETS: { type: "assets" },
            REQUEST_LIMITER: { type: "rate-limit", namespace: "1001", simple: { limit: 600, period: 60 } }, // as deployed
            USER_REQUEST_LIMITER: { type: "rate-limit", namespace: "1002", simple: { limit: 50, period: 60 } },
            APP_SECRET: text(SECRET),
            META_GRAPH_VERSION: text("v26.0"),
            // Third-party keys are never read from the environment: they are set below, in Settings, for the owner.
            META_ACCESS_TOKEN: text("ignored-env-token"),
            META_APP_SECRET: text("test-meta-secret"),
            META_WEBHOOK_VERIFY_TOKEN: text("test-verify"),
            TIKTOK_CLIENT_KEY: text("test-tiktok-client"),
            TIKTOK_CLIENT_SECRET: text("test-tiktok-secret"),
            TIKTOK_REDIRECT_URI: text("https://app.test/api/connections/tiktok/callback"),
            PUBLIC_BASE_URL: text("https://app.test"),
            FEATURE_WATERMARK_GENERAL_TAB: text("false"),
          },
        },
        dev: {
          outboundService: {
            type: "fetcher",
            handler: (req) => {
              outbound.push(req.url);
              if (req.url === "https://open.tiktokapis.com/v2/oauth/token/") {
                return Response.json({ access_token: "access", refresh_token: "rotated" }) as never;
              }
              if (req.url === "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name") {
                return Response.json({
                  data: { user: { open_id: "profile-id", display_name: "Test Profile" } },
                }) as never;
              }
              if (new URL(req.url).searchParams.get("fields")?.includes("business_discovery.username(queue_batch)")) {
                return Response.json({
                  business_discovery: {
                    username: "queue_batch",
                    media: {
                      data: [
                        {
                          id: "batch-photo-1",
                          media_type: "IMAGE",
                          media_url: "https://example.test/photo1.jpg",
                          timestamp: new Date().toISOString(),
                          like_count: 5,
                        },
                        {
                          id: "batch-photo-2",
                          media_type: "IMAGE",
                          media_url: "https://example.test/photo2.jpg",
                          timestamp: new Date().toISOString(),
                          like_count: 10,
                        },
                      ],
                    },
                  },
                }) as never;
              }
              return new Response("tests have no network", { status: 599 }) as never;
            },
          },
        },
      },
    ],
  });
  db = (await mf.getD1Database("DB")) as object as D1Database;
  // What "wrangler d1 migrations apply" does: every file, in order.
  for (const m of loadMigrations())
    for (const stmt of m
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean))
      await db.prepare(stmt).run();
  // What "npm run account -- --local" does: the hash is made outside the Worker, with Cloudflare's rounds.
  await buildAccountsModule({
    database: new CloudflareD1Provider(db),
    clock: { now: () => Date.now() },
    log: new AppLogger([]),
    mailer: new LogMailer(new AppLogger([])),
    appSecret: SECRET,
    passwordRounds: PASSWORD_ROUNDS.cloudflare,
    signupOpen: false,
    keyDefs: [],
  }).accountService.setOwnerAccount("owner@example.com", "correct horse");
  const res: MiniflareResponse = await call("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "owner@example.com", password: "correct horse" }),
  });
  if (res.status !== 200) throw new Error(`login: ${res.status} ${await res.text()}`);
  cookie = res.headers.get("set-cookie")!.split(";")[0] ?? "";
  // The owner's own keys, as entered in Settings → Connections (stored encrypted in D1).
  const keys: Record<string, string> = {
    META_ACCESS_TOKEN: "test-token",
    META_IG_USER_ID: "1",
    META_PAGE_ID: "2",
    GEMINI_API_KEY: "test-key",
  };
  for (const [name, value] of Object.entries(keys)) {
    const saved: MiniflareResponse = await call(`/api/keys/${name}`, {
      method: "PUT",
      body: JSON.stringify({ value }),
    });
    if (saved.status !== 200) throw new Error(`key ${name}: ${saved.status} ${await saved.text()}`);
  }
});

afterAll(() => mf?.dispose());
beforeEach(() => void (outbound.length = 0));

describe("Cloudflare Worker (workerd, local D1/KV/queue)", () => {
  it("links TikTok through OAuth and saves the encrypted grant in D1", async () => {
    const headers: Record<string, string> = { origin: "https://app.test" };
    const started: MiniflareResponse = await call("/api/connections/tiktok/start", { method: "POST", headers });
    expect(started.status).toBe(200);
    const authorize: URL = new URL(((await started.json()) as { url: string }).url);
    expect(authorize.hostname).toBe("www.tiktok.com");
    const state: string = authorize.searchParams.get("state") ?? "";
    const stateCookie: string = started.headers.get("set-cookie")?.split(";")[0] ?? "";
    const linked: MiniflareResponse = await call(`/api/connections/tiktok/callback?code=test-code&state=${state}`, {
      headers: { cookie: `${cookie}; ${stateCookie}` },
      redirect: "manual",
    });
    expect(linked.headers.get("location")).toBe("/?connection=linked#setup");
    expect(outbound).toEqual([
      "https://open.tiktokapis.com/v2/oauth/token/",
      "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name",
    ]);
    expect(await (await call("/api/connections")).json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ provider: "tiktok", account: { id: "profile-id", name: "Test Profile" } }),
      ]),
    );
    const stored: { value: string } | null = await db
      .prepare("SELECT value FROM settings WHERE persona_id = 'owner' AND key = 'connection.tiktok'")
      .first();
    expect(stored?.value).toContain('"grant":"v2.');
    expect(stored?.value).not.toContain("rotated");
  });

  it("refuses a flood from one network, also on public files, and no other network", async () => {
    const status = async (ip: string, path: string): Promise<number> => {
      const response: MiniflareResponse = await call(path, { headers: { "cf-connecting-ip": ip } });
      await response.arrayBuffer();
      return response.status;
    };
    // Counted in fixed minutes: more than two limits' worth, so a new minute in between cannot hide it.
    let refused: number = 0;
    for (let i: number = 0; i < 1300 && !refused; i++)
      if ((await status("203.0.113.9", "/pub/results/none.jpg")) === 429) refused = i;
    expect(refused).toBeGreaterThanOrEqual(600);
    expect(await status("203.0.113.9", "/api/health")).toBe(429);
    expect(await status("203.0.113.10", "/api/health")).toBe(200);
  }, 60_000);

  it("counts wrong logins in D1, and asks for a two-factor code or a recovery code", async () => {
    const send = (path: string, body: unknown, session: string = cookie): Promise<MiniflareResponse> =>
      call(path, { method: "POST", body: JSON.stringify(body), headers: { cookie: session } });
    const guesses: number[] = await Promise.all(
      Array.from(
        { length: 8 },
        async () => (await send("/api/auth/login", { email: "x@example.com", password: "no" }, "")).status,
      ),
    );
    expect(guesses.toSorted()).toEqual([401, 401, 401, 401, 401, 429, 429, 429]);

    const password = "correct horse";
    const { secret } = (await (await send("/api/auth/two-factor/setup", { password })).json()) as { secret: string };
    const code: string = totp(secret);
    const enabled: MiniflareResponse = await send("/api/auth/two-factor/enable", { code });
    expect(enabled.status).toBe(200);
    const { recoveryCodes } = (await enabled.json()) as { recoveryCodes: string[] };
    const login: MiniflareResponse = await send("/api/auth/login", { email: "owner@example.com", password }, "");
    const { challenge } = (await login.json()) as { challenge: string };
    expect(login.headers.get("set-cookie")).toBeNull();
    expect((await send("/api/auth/login/code", { challenge, code }, "")).status).toBe(400); // used already
    expect((await send("/api/auth/login/code", { challenge, code: recoveryCodes[0] }, "")).status).toBe(200);
    expect((await send("/api/auth/two-factor/disable", { password, code: recoveryCodes[1] })).status).toBe(200);
    expect(await (await call("/api/auth/two-factor")).json()).toEqual({ enabled: false, recoveryCodesLeft: 0 });
  });

  it("claims a publication atomically in D1", async () => {
    const publicationRepo: PublicationRepo = new PublicationRepoImpl(new CloudflareD1Provider(db), "owner");
    const draft: Publication = {
      id: "d1-claim",
      resultIds: [],
      caption: "",
      hashtags: [],
      altText: "",
      locationId: null,
      collaborators: [],
      aiLabel: true,
      paidPartnership: false,
      offerId: null,
      platforms: ["instagram"],
      mode: "manual",
      scheduledAt: null,
      status: PublicationStatus.DRAFT,
      results: [],
      publishedAt: null,
      createdAt: 1,
      updatedAt: 1,
      version: 0,
    };
    await publicationRepo.save(draft);
    const publishing: {
      status: PublicationStatus;
      updatedAt: number;
      id: string;
      resultIds: string[];
      caption: string;
      hashtags: string[];
      altText: string;
      locationId: string | null;
      collaborators: string[];
      aiLabel: boolean;
      paidPartnership: boolean;
      offerId: string | null;
      platforms: Platform[];
      mode: PublishMode;
      format?: PublicationFormat;
      scheduledAt: number | null;
      results: PlatformResult[];
      publishedAt: number | null;
      createdAt: number;
      version: number;
    } = { ...draft, status: PublicationStatus.PUBLISHING, updatedAt: 2 };
    expect(await publicationRepo.saveIfUnchanged(draft, publishing)).toEqual({ ...publishing, version: 1 });
    expect(await publicationRepo.saveIfUnchanged(draft, publishing)).toBeNull();
    expect((await publicationRepo.find(draft.id))?.version).toBe(1);
    // D1 batch: guarded child writes (INSERT ... SELECT ... WHERE EXISTS ... ON CONFLICT) apply only with the right version.
    const posted: Publication = {
      ...publishing,
      version: 1,
      status: PublicationStatus.PUBLISHED,
      results: [{ platform: "instagram", ok: true, id: "ig-d1" }],
    };
    expect(await publicationRepo.saveIfUnchanged(draft, posted)).toBeNull();
    expect((await publicationRepo.find(draft.id))?.results).toEqual([]);
    expect(await publicationRepo.saveIfUnchanged({ ...publishing, version: 1 }, posted)).toEqual({
      ...posted,
      version: 2,
    });
    expect((await publicationRepo.find(draft.id))?.results).toEqual(posted.results);
    expect(
      await db.prepare("SELECT post_id FROM social_posts WHERE publication_id = ?").bind(draft.id).first("post_id"),
    ).toBe("ig-d1");
    await db.prepare("DELETE FROM social_posts WHERE publication_id = ?").bind(draft.id).run();
    await publicationRepo.remove(draft.id);
  });

  it("health needs no login; the API does; the client comes from the assets", async () => {
    expect(await (await mf.dispatchFetch("https://app.test/api/health")).json()).toEqual({
      ok: true,
      runtime: "cloudflare",
    });
    expect((await mf.dispatchFetch("https://app.test/api/sources")).status).toBe(401);
    expect((await call("/api/watermark/status")).status).toBe(404);
    const {
      features,
    }: { features: { watermarkGeneralTab: boolean; watermarkCustomAvailable: boolean; videoDownload: boolean } } =
      (await (await call("/api/status")).json()) as {
        features: { watermarkGeneralTab: boolean; watermarkCustomAvailable: boolean; videoDownload: boolean };
      };
    expect(features).toEqual({ watermarkGeneralTab: false, watermarkCustomAvailable: false, videoDownload: true });
    expect(await (await mf.dispatchFetch("https://app.test/trends")).text()).toMatch(/<div id="root"|<!doctype html/i);
  });

  it.each([
    ["/terms-of-service/", "Terms of Service"],
    ["/privacy-policy/", "Privacy Policy"],
  ])("serves %s without a session", async (path, title) => {
    const response: MiniflareResponse = await mf.dispatchFetch(`https://app.test${path}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(await response.text()).toContain(`<h1>${title}</h1>`);
  });

  it("the migration files make every table and index on D1", async () => {
    const rows: { type: string; name: string }[] = (
      await db.prepare("SELECT type, name FROM sqlite_master WHERE type IN ('table', 'index') ORDER BY name").all()
    ).results as { type: string; name: string }[];
    const tables: string[] = rows.filter((r) => r.type === "table").map((r) => r.name);
    const indexes: string[] = rows.filter((r) => r.type === "index").map((r) => r.name);
    for (const t of [
      "trend_sources",
      "trend_source_stats",
      "trend_posts",
      "trend_post_snapshots",
      "studio_ideas",
      "studio_idea_slides",
      "studio_idea_assets",
      "studio_publications",
      "studio_publication_assets",
      "studio_publication_targets",
      "hashtag_quota",
      "social_posts",
      "social_post_metrics",
      "inbox_items",
      "webhook_accounts",
      "api_calls",
      "settings",
      "logs",
    ])
      expect(tables).toContain(t);
    for (const idx of [
      "api_calls_at",
      "trend_posts_first_seen",
      "trend_posts_status_source",
      "trend_posts_posted_at",
      "trend_source_stats_at",
      "studio_ideas_created_at",
      "studio_idea_slides_prompt_kind",
      "studio_idea_assets_created_at",
      "studio_publications_created_at",
      "studio_publications_status_scheduled",
      "studio_publications_status_updated",
      "studio_publication_assets_asset",
      "social_posts_publication",
      "social_posts_platform_published",
      "social_post_metrics_insights",
      "social_post_metrics_analytics_at",
      "social_post_metrics_publication",
      "trend_sources_kind_name",
      "inbox_items_status",
      "inbox_items_received",
      "inbox_items_reply",
      "webhook_accounts_account",
      "personas_user",
    ])
      expect(indexes).toContain(idx);
  });

  it("sources and settings are saved in D1", async () => {
    const added: { id: string } = (await (
      await call("/api/sources", { method: "POST", body: JSON.stringify({ kind: "account", name: "someone" }) })
    ).json()) as { id: string };
    const list: { id: string }[] = (await (await call("/api/sources")).json()) as { id: string }[];
    expect(list.map((s) => s.id)).toContain(added.id);
    expect(
      (await call("/api/settings/accountPage", { method: "PUT", body: JSON.stringify({ value: "12" }) })).status,
    ).toBe(200);
    expect(
      ((await (await call("/api/settings")).json()) as { items: { key: string; value: string }[] }).items.find(
        (i) => i.key === "accountPage",
      )!.value,
    ).toBe("12");
  });

  it("a second persona on D1: its own data, the shared AI key, and back again", async () => {
    const mine: string = cookie;
    const made: MiniflareResponse = await call("/api/personas", {
      method: "POST",
      body: JSON.stringify({ name: "Second" }),
    });
    expect(made.status).toBe(200);
    cookie = made.headers.get("set-cookie")!.split(";")[0] ?? "";
    expect(await (await call("/api/sources")).json()).toEqual([]);
    const keys = (await (await call("/api/keys")).json()) as { name: string; set: boolean }[];
    expect(keys.filter((key) => key.set).map((key) => key.name)).toEqual(["GEMINI_API_KEY"]);
    const back: MiniflareResponse = await call("/api/personas/owner/open", { method: "POST" });
    expect(back.status).toBe(200);
    cookie = back.headers.get("set-cookie")!.split(";")[0] ?? "";
    expect(cookie).not.toBe(mine);
    expect(await (await call("/api/sources")).json()).not.toEqual([]);
  });

  it("deletes that persona on D1 and KV: its rows and files go, the open one's stay", async () => {
    const status = async (): Promise<{ id: string }[]> =>
      ((await (await call("/api/auth/status")).json()) as { personas: { id: string }[] }).personas;
    const second: string = (await status()).find(({ id }) => id !== "owner")!.id;
    const kv: Awaited<ReturnType<Miniflare["getKVNamespace"]>> = await mf.getKVNamespace("MEDIA_KV");
    for (const key of [`results/${second}/a.jpg`, `persona/${second}/b.jpg`, "results/stays.jpg"])
      await kv.put(key, "x");
    expect((await call("/api/personas/owner", { method: "DELETE" })).status).toBe(409);
    expect(await (await call(`/api/personas/${second}/deletion`)).json()).toEqual({ scheduledPosts: 0 });
    expect((await call(`/api/personas/${second}`, { method: "DELETE" })).status).toBe(200);
    expect(await status()).toEqual([expect.objectContaining({ id: "owner" })]);
    const names: string[] = (await kv.list()).keys.map(({ name }) => name);
    expect(names).toContain("results/stays.jpg");
    expect(names.filter((name) => name.includes(second))).toEqual([]);
    for (const table of ["persona_keys", "style_presets", "settings", "sessions"])
      expect(
        (await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE persona_id = ?`).bind(second).first())?.n,
      ).toBe(0);
    await kv.delete("results/stays.jpg");
  });

  it("/pub/results serves Flow images from KV without login (for Meta), nothing else", async () => {
    const bucket: Awaited<ReturnType<Miniflare["getKVNamespace"]>> = await mf.getKVNamespace("MEDIA_KV");
    await bucket.put("results/a.jpg", new Uint8Array([1, 2, 3]).buffer);
    await bucket.put("refs/private.jpg", new Uint8Array([9]).buffer);
    const res: MiniflareResponse = await mf.dispatchFetch("https://app.test/pub/results/a.jpg");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).toMatch(/max-age/);
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([1, 2, 3]);
    expect((await mf.dispatchFetch("https://app.test/pub/results/missing.jpg")).status).toBe(404);
    const other: MiniflareResponse = await mf.dispatchFetch("https://app.test/pub/refs/private.jpg"); // not a Flow result: never read from the store
    expect(other.headers.get("content-type")).not.toBe("image/jpeg");
    expect([...new Uint8Array(await other.arrayBuffer())]).not.toEqual([9]);
  });

  it("Flow videos (MP4, MOV) stored in KV are served with a video type", async () => {
    const bucket: Awaited<ReturnType<Miniflare["getKVNamespace"]>> = await mf.getKVNamespace("MEDIA_KV");
    await bucket.put("results/v.mp4", new Uint8Array([0, 0, 0, 0x18]).buffer);
    await bucket.put("results/v.mov", new Uint8Array([1]).buffer);
    const mp4: MiniflareResponse = await mf.dispatchFetch("https://app.test/pub/results/v.mp4");
    expect(mp4.status).toBe(200);
    expect(mp4.headers.get("content-type")).toBe("video/mp4");
    expect([...new Uint8Array(await mp4.arrayBuffer())]).toEqual([0, 0, 0, 0x18]);
    const range: MiniflareResponse = await mf.dispatchFetch("https://app.test/pub/results/v.mp4", {
      headers: { Range: "bytes=2-" },
    });
    expect(range.status).toBe(206);
    expect(range.headers.get("content-range")).toBe("bytes 2-3/4");
    expect([...new Uint8Array(await range.arrayBuffer())]).toEqual([0, 0x18]);
    const head: MiniflareResponse = await mf.dispatchFetch("https://app.test/pub/results/v.mp4", {
      method: "HEAD",
    });
    expect(head.headers.get("content-length")).toBe("4");
    expect(await head.text()).toBe("");
    expect((await mf.dispatchFetch("https://app.test/pub/results/v.mov")).headers.get("content-type")).toBe(
      "video/quicktime",
    );
  });

  it("a signed Meta webhook lands in the persona's inbox in D1; an unsigned one is refused", async () => {
    await db
      .prepare(
        "INSERT INTO webhook_accounts (persona_id, plugin_id, account_id, live, updated_at) VALUES ('owner', 'meta', '1', 1, 0)",
      )
      .run();
    const body: string = JSON.stringify({
      object: "instagram",
      entry: [
        {
          id: "1",
          time: Math.floor(Date.now() / 1000),
          changes: [{ field: "comments", value: { id: "c1", text: "Where?", from: { id: "9", username: "fan" } } }],
        },
      ],
    });
    const signature: string = "sha256=" + createHmac("sha256", "test-meta-secret").update(body).digest("hex");
    const push = (headers: Record<string, string>): Promise<MiniflareResponse> =>
      mf.dispatchFetch("https://app.test/api/webhooks/meta", { method: "POST", body, headers });
    expect((await push({})).status).toBe(403);
    expect((await push({ "X-Hub-Signature-256": signature })).status).toBe(200);
    expect((await push({ "X-Hub-Signature-256": signature })).status).toBe(200);
    expect(await (await call("/api/inbox")).json()).toMatchObject({
      live: true,
      items: [{ id: "instagram:c1", text: "Where?", intent: "question", status: "open" }],
    });
  });

  it("queue: an inbox sync that Meta refuses is logged and acked", async () => {
    const r = await (
      await mf.getWorker()
    ).queue("ai-persona-fetch", [{ id: "m-inbox", timestamp: new Date(), attempts: 1, body: { inboxSync: true } }]);
    expect(r.explicitAcks).toContain("m-inbox");
    expect((await logs()).some((l) => l.level === "warn" && l.msg.startsWith("Inbox instagram:"))).toBe(true);
  });

  it("queue: Autopilot works on one step per message; without a trend the post waits with the reason", async () => {
    const settings = {
      enabled: true,
      approval: "ask",
      media: "photos",
      times: ["09:00", "21:00"],
      timeZone: "Asia/Ho_Chi_Minh",
    };
    await db.prepare("DELETE FROM autopilot_runs").run();
    const image: MiniflareResponse = await call("/api/keys/CLOUDFLARE_API_TOKEN", {
      method: "PUT",
      body: JSON.stringify({ value: "test-image-key" }),
    });
    expect(image.status).toBe(200);
    await call("/api/keys/CLOUDFLARE_ACCOUNT_ID", { method: "PUT", body: JSON.stringify({ value: "a".repeat(32) }) });
    const res: MiniflareResponse = await call("/api/autopilot/settings", {
      method: "PUT",
      body: JSON.stringify(settings),
    });
    expect(res.status, await res.clone().text()).toBe(200);
    const { runs } = (await res.json()) as { runs: { id: string; status: string }[] };
    expect(runs.length).toBeGreaterThan(0);
    // The page got its answer before any work: the queue does it (it has no consumer here, so the test hands it over).
    expect(runs.every((run) => run.status === "preparing")).toBe(true);
    expect(outbound).toEqual([]);
    await db.prepare("UPDATE trend_posts SET status = 'skipped'").run();
    const id: string = runs[0]!.id;
    const done = await (
      await mf.getWorker()
    ).queue("ai-persona-fetch", [{ id: "m-auto", timestamp: new Date(), attempts: 1, body: { autopilotRunId: id } }]);
    expect(done.explicitAcks).toContain("m-auto");
    const row = await db
      .prepare("SELECT status, failures, error, lease_until FROM autopilot_runs WHERE id = ?")
      .bind(id)
      .first();
    expect(row).toMatchObject({ status: "preparing", failures: 0, lease_until: 0 });
    expect(row?.error).toContain("No new photo in Trends");
    await call("/api/autopilot/settings", { method: "PUT", body: JSON.stringify({ ...settings, enabled: false }) });
  });

  it("hourly cron runs and logs its summary to D1", async () => {
    const worker: Awaited<ReturnType<Miniflare["getWorker"]>> = await mf.getWorker();
    const r: { outcome: string; noRetry: boolean } = await worker.scheduled({ cron: "0 * * * *" });
    expect(r.outcome).toBe("ok");
    expect((await logs()).some((l) => l.level === "info" && l.msg.startsWith("Hourly:"))).toBe(true);
  });

  it("every-minute cron (publish due posts) runs with nothing to publish", async () => {
    const r: { outcome: string; noRetry: boolean } = await (await mf.getWorker()).scheduled({ cron: "* * * * *" });
    expect(r.outcome).toBe("ok");
    expect(outbound).toEqual([]);
  });

  it("timing: one JSON line per request (route pattern, status), active cron run and queue message", async () => {
    consoleLines.length = 0;
    await call("/api/sources");
    await mf.dispatchFetch("https://app.test/api/health");
    await mf.dispatchFetch("https://app.test/pub/results/nothing.jpg");
    await (await mf.getWorker()).scheduled({ cron: "* * * * *" }); // nothing due: skipped from timing logs
    await (await mf.getWorker()).scheduled({ cron: "0 * * * *" });
    await new Promise((r) => setTimeout(r, 300)); // console lines arrive a moment later
    const timing: JsonObject[] = consoleLines.filter((l) => l.msg === "timing");
    expect(timing).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "request", method: "GET", route: "/api/sources", status: 200, cold: false }),
        expect.objectContaining({ kind: "request", route: "/pub/results/:file", status: 404 }),
        expect.objectContaining({ kind: "cron", cron: "0 * * * *" }),
      ]),
    );
    expect(timing.some((l) => l.route === "/api/health")).toBe(false);
    expect(timing.some((l) => l.cron === "* * * * *")).toBe(false);
    expect(timing.every((l) => typeof l.ms === "number")).toBe(true);
  });

  it("raw-byte upload goes to KV, is timed with its size, and Meta can download it", async () => {
    await new CandidateRepoImpl(new CloudflareD1Provider(db), "owner").save({
      id: "idea-w",
      postId: "p",
      mediaIndex: 0,
      media: [],
      ideas: [],
      status: "done",
      error: null,
      createdAt: Date.now(),
    } as object as Candidate);
    consoleLines.length = 0;
    const image: Uint8Array<ArrayBuffer> = new Uint8Array(200_000).fill(7);
    const res: MiniflareResponse = await call("/api/candidates/idea-w/results?w=1080&h=1350", {
      method: "POST",
      body: image,
      headers: { "Content-Type": "image/jpeg" },
    });
    expect(res.status).toBe(200);
    const r: { file: string; width: number; bytes: number } = (await res.json()) as {
      file: string;
      width: number;
      bytes: number;
    };
    expect(r).toMatchObject({ width: 1080, bytes: image.length });
    const kv: Awaited<ReturnType<Miniflare["getKVNamespace"]>> = await mf.getKVNamespace("MEDIA_KV");
    expect((await kv.get(r.file, "arrayBuffer"))?.byteLength).toBe(image.length);
    const pub: MiniflareResponse = await mf.dispatchFetch("https://app.test/pub/" + r.file);
    expect((await pub.arrayBuffer()).byteLength).toBe(image.length);
    await new Promise((ok) => setTimeout(ok, 300));
    expect(consoleLines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          msg: "timing",
          route: "/api/candidates/:id/results",
          method: "POST",
          status: 200,
          bytesIn: image.length,
        }),
      ]),
    );
  });

  it("queue: one source per message; a Meta failure is logged and the message acked, never a crash", async () => {
    const { id }: { id: string } = (await (
      await call("/api/sources", { method: "POST", body: JSON.stringify({ kind: "account", name: "queue_test" }) })
    ).json()) as { id: string };
    const r: {
      outcome: string;
      ackAll: boolean;
      retryBatch: { retry: boolean; delaySeconds?: number };
      explicitAcks: string[];
      retryMessages: { msgId: string; delaySeconds?: number }[];
    } = await (
      await mf.getWorker()
    ).queue("ai-persona-fetch", [{ id: "m1", timestamp: new Date(), attempts: 1, body: { sourceId: id } }]);
    expect(r.outcome).toBe("ok");
    expect(r.explicitAcks).toContain("m1");
    expect(outbound.length).toBeGreaterThan(0);
    expect(outbound.every((u) => !u.includes("test-token") || u.startsWith("https://graph."))).toBe(true);
    expect((await logs()).some((l) => l.level === "warn" && l.msg.startsWith(id + ":"))).toBe(true);
  });

  it("queue: a message from before migration 0030 still runs for its own persona, never for the owner", async () => {
    await (
      await mf.getWorker()
    ).queue("ai-persona-fetch", [
      { id: "m-old", timestamp: new Date(), attempts: 1, body: { tenantId: "t_queued_before", inboxSync: true } },
    ]);
    expect((await logs()).map(({ msg }) => msg)).toContain("Queue job: Unknown persona t_queued_before");
  });

  it("queue: handles insightPubId and publishId messages safely and acks them", async () => {
    const r: {
      outcome: string;
      ackAll: boolean;
      retryBatch: { retry: boolean; delaySeconds?: number };
      explicitAcks: string[];
      retryMessages: { msgId: string; delaySeconds?: number }[];
    } = await (
      await mf.getWorker()
    ).queue("ai-persona-fetch", [
      { id: "m-ins", timestamp: new Date(), attempts: 1, body: { insightPubId: "missing-pub" } },
      { id: "m-pub", timestamp: new Date(), attempts: 1, body: { publishId: "missing-pub" } },
    ]);
    expect(r.outcome).toBe("ok");
    expect(r.explicitAcks).toEqual(expect.arrayContaining(["m-ins", "m-pub"]));
  });

  it("queue batches page writes in D1 and preserves an existing post's review status", async () => {
    const { id }: { id: string } = (await (
      await call("/api/sources", { method: "POST", body: JSON.stringify({ kind: "account", name: "queue_batch" }) })
    ).json()) as { id: string };
    const worker: Awaited<ReturnType<Miniflare["getWorker"]>> = await mf.getWorker();
    const queuePage: (messageId: string) => Promise<{
      outcome: string;
      ackAll: boolean;
      retryBatch: { retry: boolean; delaySeconds?: number };
      explicitAcks: string[];
      retryMessages: { msgId: string; delaySeconds?: number }[];
    }> = (messageId: string) =>
      worker.queue("ai-persona-fetch", [{ id: messageId, timestamp: new Date(), attempts: 1, body: { sourceId: id } }]);
    expect((await queuePage("batch-first")).explicitAcks).toContain("batch-first");
    expect(
      (await db.prepare("SELECT COUNT(*) AS count FROM trend_posts WHERE source_id = ?").bind(id).first())?.count,
    ).toBe(2);
    await db.prepare("UPDATE trend_posts SET status = 'skipped' WHERE id = ?").bind("batch-photo-1").run();
    expect((await queuePage("batch-repeat")).explicitAcks).toContain("batch-repeat");
    expect(
      (await db.prepare("SELECT status FROM trend_posts WHERE id = ?").bind("batch-photo-1").first())?.status,
    ).toBe("skipped");
    expect(
      (
        await db
          .prepare("SELECT COUNT(*) AS count FROM trend_post_snapshots WHERE post_id = ?")
          .bind("batch-photo-1")
          .first()
      )?.count,
    ).toBeGreaterThan(0);
  });
});
