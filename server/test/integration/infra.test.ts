import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import { describe, expect, it, vi } from "vitest";
import { configFrom, parseEnv } from "@/modules/shared/infra/config/config";
import type { YoutubeCredentials } from "@/plugins/youtube/model/youtube-credentials";
import { GeminiClientImpl } from "@/plugins/gemini/gemini-client-impl";
import type { GeminiClient } from "@/plugins/gemini/gemini-client";
import { pacificDayStart, RateLimiter } from "@/modules/shared/infra/client/rate-limiter";
import { YoutubeClientImpl } from "@/plugins/youtube/youtube-client-impl";
import type { YoutubeClient } from "@/plugins/youtube/youtube-client";
import type { YoutubeVideoMetadata } from "@/plugins/youtube/model/youtube-payload";
import { YoutubeError } from "@/plugins/youtube/youtube-error";
import { MetaClientImpl } from "@/plugins/meta/meta-client-impl";
import type { HashtagCache, TrendFeed } from "@/modules/trends";
import { FacebookPublisher } from "@/plugins/meta/facebook-publisher";
import { InstagramInsightsFeed } from "@/plugins/meta/instagram-insights-feed";
import { InstagramPublisher } from "@/plugins/meta/instagram-publisher";
import { MetaTrendFeed, parsePost } from "@/plugins/meta/meta-trend-feed";
import {
  type PublishRequest,
  AnalyticsRepo,
  MetricsRepoImpl,
  PublicationRepoImpl,
  type InsightsFeed,
  type Publication,
  type Publisher,
} from "@/modules/publishing";
import { PublicationFormat } from "@/modules/publishing";
import { parseName } from "@/modules/settings";
import { CandidateRepoImpl, type Candidate } from "@/modules/studio";
import type { CallLogRepo } from "@/modules/shared/domain/port/call-log-repo";
import { CallLogRepoImpl } from "@/modules/shared/infra/persistence/call-log-repo-impl.ts";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import {
  HashtagCacheImpl,
  PostRepoImpl,
  SourceStatsRepoImpl,
  type PostRepo,
  type SourceStatsRepo,
} from "@/modules/trends";
import { DatabaseSync } from "node:sqlite";
import {
  loadMigrations,
  migrate,
  openNodeSql,
  SqliteProvider,
} from "@/modules/shared/infra/persistence/sqlite-provider";
import { perHour } from "@/modules/trends";
import type { Post, Snapshot } from "@/modules/trends";
import { QuotaExhausted } from "@/modules/shared/domain/valueobject/quota-exhausted";
import type { FetchedPost, FeedPage } from "@/modules/trends/index";
import type { PlatformResult } from "@/modules/publishing/index";
import type * as SecretsModule from "@/modules/shared/infra/config/secrets";
import type { Signer as SecretsSigner } from "@/modules/shared/infra/config/secrets";
import type { webcrypto } from "node:crypto";

describe("config", () => {
  it("parses quotes, comments, export and values with spaces", () => {
    expect(parseEnv('# c\nexport A=1\nB="x y"\nC = a, b\n')).toEqual({ A: "1", B: "x y", C: "a, b" });
  });
  it("reads the persona name", () => {
    expect(parseName("- **Name:** Celine Melita")).toBe("Celine Melita");
    expect(parseName("Name: (fill in)")).toBeNull();
  });
});

describe("meta parsing", () => {
  it("expands carousels, keeps reels without media_url, and reads hidden likes as null", () => {
    const carousel: FetchedPost = parsePost(
      {
        id: 1,
        media_type: "CAROUSEL_ALBUM",
        timestamp: "2026-12-08T11:11:36+0000",
        comments_count: 8,
        children: {
          data: [
            { media_type: "IMAGE", media_url: "a" },
            { media_type: "VIDEO", thumbnail_url: "t" },
          ],
        },
      },
      "cas",
    );
    expect(carousel.media).toEqual([
      { type: "IMAGE", url: "a", thumbnailUrl: null },
      { type: "VIDEO", url: null, thumbnailUrl: "t" },
    ]);
    expect(carousel.likes).toBeNull();
    expect(carousel.postedAt).toBe(Date.UTC(2026, 11, 8, 11, 11, 36));
    const reel: FetchedPost = parsePost(
      { id: 2, media_type: "VIDEO", media_product_type: "REELS", thumbnail_url: "t", like_count: 5 },
      "tina",
    );
    expect(reel.media).toEqual([{ type: "VIDEO", url: null, thumbnailUrl: "t" }]);
  });
});

function fakeHttp(routes: [RegExp, JsonValue][], calls: string[] = []) {
  return (async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url} ${init?.body ?? ""}`);
    const hit: [RegExp, JsonValue] | undefined = routes.find(([re]) => re.test(url + " " + (init?.body ?? "")));
    const body: string | number | boolean | JsonObject | JsonValue[] | { error: { message: string } } | null = hit
      ? hit[1]
      : { error: { message: "no route" } };
    return new Response(JSON.stringify(body), {
      status: hit ? 200 : 400,
      headers: { "x-app-usage": '{"call_count":12}' },
    });
  }) as object as typeof fetch;
}

/** Meta fetches the file by its address, so nobody reads it here. */
const noBytes = (): Promise<Uint8Array> => Promise.reject(new Error("not read"));

describe("Meta video publishing", () => {
  const video: PublishRequest["media"][number] = {
    url: "https://media.example/clip.mp4",
    kind: "video",
    read: noBytes,
  };
  const image: PublishRequest["media"][number] = {
    url: "https://media.example/photo.jpg",
    kind: "image",
    read: noBytes,
  };
  const post: {
    media: PublishRequest["media"][number][];
    caption: string;
    altText: string;
    locationId: null;
    collaborators: never[];
    aiLabel: boolean;
    paidPartnership: boolean;
  } = {
    media: [video],
    caption: "Caption",
    altText: "Alt text",
    locationId: null,
    collaborators: [],
    aiLabel: true,
    paidPartnership: false,
  };

  it.each([
    [PublicationFormat.REEL, "REELS"],
    [PublicationFormat.STORY, "STORIES"],
  ] as const)("makes an Instagram %s container before publishing", async (format, mediaType) => {
    const calls: string[] = [];
    const http: typeof fetch = fakeHttp(
      [
        [new RegExp(`/ig/media .*video_url=.*media_type=${mediaType}`), { id: "container" }],
        [/container\?fields=status_code/, { status_code: "FINISHED" }],
        [/media_publish creation_id=container/, { id: "published" }],
        [/published\?fields=permalink/, { permalink: "https://example.test/post" }],
      ],
      calls,
    );
    const publisher: Publisher = new InstagramPublisher(new MetaClientImpl("token", "ig", "v26.0", http));
    expect(await publisher.publish({ ...post, format })).toMatchObject({ ok: true, id: "published" });
    expect(calls[0]!.includes("caption=")).toBe(format !== PublicationFormat.STORY);
    expect(calls[0]).not.toContain("alt_text=");
    expect(calls[0]).toContain("is_ai_generated=true");
    expect(calls[0]).not.toContain("is_paid_partnership");
    calls.length = 0;
    await publisher.publish({ ...post, format, aiLabel: false, paidPartnership: true });
    expect(calls[0]).not.toContain("is_ai_generated");
    expect(calls[0]).toContain("is_paid_partnership=true");
  });

  it.each([
    [PublicationFormat.REEL, "video_reels"],
    [PublicationFormat.STORY, "video_stories"],
  ] as const)("uses the Page token for Facebook's hosted %s transfer", async (format, edge) => {
    const http: typeof fetch = (async (input: string, init?: RequestInit) => {
      const url: URL = new URL(input);
      const body: URLSearchParams = new URLSearchParams(String(init?.body ?? ""));
      if (url.pathname.endsWith("/page")) return Response.json({ access_token: "page-token" });
      if (url.hostname === "rupload.facebook.com") {
        expect(init?.headers).toEqual({ Authorization: "OAuth page-token", file_url: video.url });
        return Response.json({ success: true });
      }
      if (url.pathname.endsWith(`/${edge}`) && body.get("upload_phase") === "start")
        return Response.json({ video_id: "clip" });
      if (url.pathname.endsWith(`/${edge}`)) {
        expect(body.get("video_state")).toBe(format === PublicationFormat.REEL ? "PUBLISHED" : null);
        expect(body.get("video_id")).toBe("clip");
        expect(body.get("is_ai_generated")).toBe("true");
        return Response.json({ success: true });
      }
      return Response.json({ permalink_url: "https://example.test/reel" });
    }) as typeof fetch;
    const publisher: Publisher = new FacebookPublisher(new MetaClientImpl("token", "ig", "v26.0", http), "page");
    expect(await publisher.publish({ ...post, format })).toMatchObject({ ok: true, id: "clip" });
  });

  it("publishes a Facebook photo story without also publishing to the feed", async () => {
    const http: typeof fetch = fakeHttp([
      [/page\?fields=access_token/, { access_token: "page-token" }],
      [/page\/photos .*published=false/, { id: "photo" }],
      [/page\/photo_stories photo_id=photo/, { post_id: "story" }],
    ]);
    const publisher: Publisher = new FacebookPublisher(new MetaClientImpl("token", "ig", "v26.0", http), "page");
    expect(await publisher.publish({ ...post, media: [image], format: PublicationFormat.STORY })).toMatchObject({
      ok: true,
      id: "story",
    });
  });
});

describe("meta client", () => {
  it("sends the token in a header, never in the URL, and tracks usage", async () => {
    const calls: string[] = [];
    let auth: string = "";
    const http: typeof fetch = (async (url: string, init?: RequestInit) => {
      calls.push(url);
      auth = (init?.headers as Record<string, string>).Authorization ?? "";
      return new Response(JSON.stringify({ username: "x" }), { headers: { "x-app-usage": '{"call_count":91}' } });
    }) as object as typeof fetch;
    const meta: MetaClientImpl = new MetaClientImpl("SECRET", "1", "v26.0", http);
    await meta.get("1", { fields: "username" });
    expect(calls[0]).not.toContain("SECRET");
    expect(auth).toBe("Bearer SECRET");
    await expect(meta.get("1")).rejects.toThrow("rate limit");
  });

  it("caches hashtag ids and enforces 30 per week", async () => {
    const db: Database = await openNodeSql(":memory:");
    const cache: HashtagCache = new HashtagCacheImpl(db, "owner");
    const calls: string[] = [];
    const meta: MetaClientImpl = new MetaClientImpl(
      "t",
      "1",
      "v26.0",
      fakeHttp(
        [
          [/ig_hashtag_search/, { data: [{ id: "h1" }] }],
          [
            /top_media/,
            {
              data: [{ id: "p", media_type: "IMAGE", media_url: "u" }],
              paging: { cursors: { after: "c2" }, next: "https://x" },
            },
          ],
        ],
        calls,
      ),
    );
    const now: number = Date.now();
    const feed: TrendFeed = new MetaTrendFeed(meta, cache, () => now);
    const first: FeedPage = await feed.hashtag("ootd", 5);
    expect(first.posts).toHaveLength(1);
    expect(first.next).toBe("c2");
    await feed.hashtag("ootd", 5, "c2");
    expect(calls.at(-1)).toContain("after=c2");
    expect(calls.filter((c) => c.includes("ig_hashtag_search"))).toHaveLength(1);
    for (let i: number = 0; i < 29; i++) await cache.save("t" + i, "x", now);
    await expect(feed.hashtag("newtag", 5)).rejects.toThrow("30 different hashtags");
  });

  it.each(["image", "video"] as const)(
    "instagram carousel with a second %s: children, wait until FINISHED, publish",
    async (kind) => {
      const calls: string[] = [];
      let n: number = 0;
      const asked: Set<string> = new Set<string>();
      const http: typeof fetch = (async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method} ${url.replace(/.*v26.0\//, "")} ${init?.body ?? ""}`);
        let body: JsonValue = {};
        if (init?.method === "POST" && url.endsWith("/media")) body = { id: "c" + ++n };
        else if (url.includes("fields=status_code")) {
          // one container per request; c1 is still processing the first time it is asked
          const id: string = new URL(url).pathname.split("/").at(-1)!;
          body = { status_code: id === "c1" && !asked.has(id) ? "IN_PROGRESS" : "FINISHED" };
          asked.add(id);
        } else if (url.endsWith("media_publish")) body = { id: "post1" };
        else if (url.includes("fields=permalink")) body = { permalink: "https://instagram.com/p/z" };
        return new Response(JSON.stringify(body));
      }) as object as typeof fetch;
      const pub: Publisher = new InstagramPublisher(new MetaClientImpl("t", "ig", "v26.0", http), async () => {});
      const r: PlatformResult = await pub.publish({
        format: PublicationFormat.CAROUSEL,
        media: [
          { url: "u1", kind: "image", read: noBytes },
          { url: "u2", kind, read: noBytes },
        ],
        caption: "Hi",
        altText: "",
        locationId: null,
        collaborators: ["a"],
        aiLabel: true,
        paidPartnership: true,
      });
      expect(r).toEqual({ platform: "instagram", ok: true, id: "post1", permalink: "https://instagram.com/p/z" });
      const posts: string[] = calls.filter((c) => c.startsWith("POST"));
      expect(posts[0]).toContain("is_carousel_item=true");
      expect(posts[1]).toContain(`${kind}_url=u2`);
      expect(posts[1]!.includes("media_type=VIDEO")).toBe(kind === "video");
      expect(posts[2]).toContain("media_type=CAROUSEL");
      expect(posts[2]).toContain("children=c1%2Cc2");
      expect(posts[2]).toContain("collaborators=%5B%22a%22%5D");
      expect(posts[3]).toContain("creation_id=c3");
      // Meta takes the labels on the carousel, not on its items.
      expect(posts.map((c) => c.includes("is_ai_generated=true"))).toEqual([false, false, true, false]);
      expect(posts.map((c) => c.includes("is_paid_partnership=true"))).toEqual([false, false, true, false]);
      // one readiness call per container still processing: c1 and c2, then only c1 again, then the carousel; never the removed ?ids=
      expect(calls.filter((c) => c.includes("status_code")).map((c) => c.split("?")[0])).toEqual([
        "GET c1",
        "GET c2",
        "GET c1",
        "GET c3",
      ]);
      expect(calls.some((c) => c.includes("ids="))).toBe(false);
    },
  );

  it("the rate-limit pause ends one hour after the last reading", async () => {
    let now: number = 1_000_000;
    const http: typeof fetch = (async () =>
      new Response("{}", { headers: { "x-app-usage": '{"call_count":95}' } })) as object as typeof fetch;
    const meta: MetaClientImpl = new MetaClientImpl("t", "1", "v26.0", http, () => now);
    await meta.get("1");
    await expect(meta.get("1")).rejects.toThrow("Paused until");
    now += 61 * 60_000;
    await expect(meta.get("1")).resolves.toEqual({});
  });

  it("throttles shared Meta usage writes to at most once per 60s below 75%", async () => {
    let now: number = 1_000_000;
    let pct: number = 12;
    const saved: { usage: number; at: number }[] = [];
    const http: typeof fetch = (async () =>
      new Response("{}", { headers: { "x-app-usage": `{"call_count":${pct}}` } })) as object as typeof fetch;
    const meta: MetaClientImpl = new MetaClientImpl("t", "1", "v26.0", http, () => now, {
      load: async () => null,
      save: async (v) => {
        saved.push(v);
      },
    });
    await meta.get("1");
    pct = 18;
    now += 10_000;
    await meta.get("1"); // within 60s and <75%: throttled
    now += 60_000;
    await meta.get("1"); // >=60s later with changed usage: saved
    expect(saved).toEqual([
      { usage: 12, at: 1_000_000 },
      { usage: 18, at: 1_070_000 },
    ]);
  });

  it("counts a hashtag as used when its posts are read, and tells when the slot frees up", async () => {
    const db: Database = await openNodeSql(":memory:");
    const cache: HashtagCache = new HashtagCacheImpl(db, "owner");
    const WEEK: number = 7 * 86_400_000;
    const t0: number = 10 * WEEK;
    await cache.save("old", "x", t0 - 8 * 86_400_000); // searched 8 days ago
    expect(await cache.usedSince(t0 - WEEK)).toBe(0);
    await cache.markUsed("old", t0 - 86_400_000); // read again yesterday
    expect(await cache.usedSince(t0 - WEEK)).toBe(1);
    expect(await cache.window(t0 - WEEK, WEEK)).toEqual([
      { name: "old", lastUsedAt: t0 - 86_400_000, freeAt: t0 - 86_400_000 + WEEK },
    ]);
  });

  it("reads post insights and falls back when a metric is not offered", async () => {
    const http: typeof fetch = (async (url: string) => {
      if (url.includes("/insights") && url.includes("views"))
        return new Response(JSON.stringify({ error: { message: "unsupported" } }), { status: 400 });
      if (url.includes("/insights"))
        return new Response(
          JSON.stringify({
            data: [
              { name: "reach", values: [{ value: 120 }] },
              { name: "saved", values: [{ value: 4 }] },
            ],
          }),
        );
      if (url.includes("/media?"))
        return new Response(JSON.stringify({ data: [{ id: "m9", permalink: "https://www.instagram.com/p/abc/" }] }));
      return new Response(JSON.stringify({ like_count: 30, comments_count: 2 }));
    }) as object as typeof fetch;
    const ins: InsightsFeed = new InstagramInsightsFeed(new MetaClientImpl("t", "ig", "v26.0", http));
    expect(await ins.metrics("m9")).toEqual({
      reach: 120,
      likes: 30,
      comments: 2,
      saved: 4,
      shares: null,
      views: null,
    });
    expect(await ins.findMediaId("https://instagram.com/p/abc?igsh=1")).toBe("m9");
  });
});

describe("rate limiter", () => {
  it("day starts at midnight Pacific", () => {
    const t: number = Date.UTC(2026, 11, 10, 12); // 04:00 PST
    expect(pacificDayStart(t)).toBe(Date.UTC(2026, 11, 10, 8));
  });

  it("waits at the per-minute limit and throws at the daily limit", async () => {
    const db: Database = await openNodeSql(":memory:");
    let now: number = Date.UTC(2026, 11, 10, 12);
    const waits: number[] = [];
    const limiter: RateLimiter = new RateLimiter(
      new CallLogRepoImpl(db, "owner"),
      { m: { rpm: 2, rpd: 3 } },
      () => now,
      async (ms) => {
        waits.push(ms);
        now += ms;
      },
    );
    await limiter.acquire("m");
    await limiter.acquire("m");
    await limiter.acquire("m");
    expect(waits.length).toBe(1);
    await expect(limiter.acquire("m")).rejects.toBeInstanceOf(QuotaExhausted);
    await limiter.acquire("other"); // no limit set
  });

  it("GeminiClient routes through custom AI Gateway baseUrl and sends cf-aig-authorization when set", async () => {
    const db: Database = await openNodeSql(":memory:");
    const lim: RateLimiter = new RateLimiter(new CallLogRepoImpl(db, "owner"), {});
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const http: typeof fetch = (async (url: string, init?: RequestInit) => {
      seen.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
      return new Response(
        JSON.stringify({
          models: [{ name: "models/gemini-3.5-flash", supportedGenerationMethods: ["generateContent"] }],
        }),
      );
    }) as object as typeof fetch;

    const direct: GeminiClient = new GeminiClientImpl("g-key", lim, http);
    await direct.check();
    expect(seen[0]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1");
    expect(seen[0]!.headers["cf-aig-authorization"]).toBeUndefined();

    const gw: GeminiClient = new GeminiClientImpl(
      "g-key",
      lim,
      http,
      "https://gateway.ai.cloudflare.com/v1/acc/ai-persona/google-ai-studio/",
      "aig-tok",
    );
    await gw.listModels();
    expect(seen[1]!.url).toBe(
      "https://gateway.ai.cloudflare.com/v1/acc/ai-persona/google-ai-studio/v1beta/models?pageSize=200",
    );
    expect(seen[1]!.headers["x-goog-api-key"]).toBe("g-key");
    expect(seen[1]!.headers["cf-aig-authorization"]).toBe("Bearer aig-tok");
  });
});

describe("test safety", () => {
  it("blocks real network calls, so tests never spend Gemini or Meta quota", async () => {
    await expect(fetch("https://generativelanguage.googleapis.com/")).rejects.toThrow("must not use the network");
  });
});

describe("secrets", async () => {
  const { Signer, hashPassword, verifyPassword }: typeof SecretsModule =
    await import("@/modules/shared/infra/config/secrets");
  it("hashes passwords with a salt and the APP_SECRET pepper", async () => {
    const h: string = await hashPassword("pass word 1", "pepper");
    expect(h).not.toContain("pass word 1");
    expect(h).not.toBe(await hashPassword("pass word 1", "pepper"));
    expect(await verifyPassword("pass word 1", h, "pepper")).toEqual({ ok: true, rehash: false });
    expect((await verifyPassword("pass word 2", h, "pepper")).ok).toBe(false);
    expect((await verifyPassword("pass word 1", h, "other secret")).ok).toBe(false); // the database alone is not enough
  });
  it("still accepts an old hash made without the pepper, and asks to rehash it", async () => {
    const { b64u }: typeof SecretsModule = await import("@/modules/shared/infra/config/secrets");
    const salt: Uint8Array<ArrayBuffer> = new Uint8Array(16);
    const key: webcrypto.CryptoKey = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode("old pw 123"),
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    const bits: Uint8Array<ArrayBuffer> = new Uint8Array(
      await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 1000 }, key, 256),
    );
    expect(await verifyPassword("old pw 123", `pbkdf2$1000$${b64u(salt)}$${b64u(bits)}`, "pepper")).toEqual({
      ok: true,
      rehash: true,
    });
  });
  it("signs cookies; another secret cannot", async () => {
    const v: SecretsSigner = new Signer("one"),
      other: SecretsSigner = new Signer("two");
    const sig: string = await v.sign("a.b");
    expect(await v.verify("a.b", sig)).toBe(true);
    expect(await v.verify("a.c", sig)).toBe(false);
    expect(await other.verify("a.b", sig)).toBe(false);
  });
});

describe("snapshots: only what the ranking needs is kept", () => {
  const MIN = 60_000;
  const post: (id: string) => Post = (id: string): Post => ({
    id,
    sourceId: "account:a",
    username: "a",
    permalink: "p",
    mediaType: "IMAGE",
    productType: null,
    caption: "",
    postedAt: 0,
    media: [],
    likes: 0,
    comments: 0,
    firstSeenAt: 0,
    lastSeenAt: 0,
    status: "new",
  });
  const kept: (repo: PostRepo, id: string) => Promise<number[]> = async (repo: PostRepo, id: string) =>
    ((await repo.snapshotsSince(-1)).get(id) ?? []).map((s) => s.at / MIN);

  it("keeps the last 30 minutes plus the newest older one", async () => {
    const repo: PostRepo = new PostRepoImpl(await openNodeSql(":memory:"), "owner");
    await repo.save(post("p"));
    for (const m of [0, 60, 120, 130, 140]) await repo.addSnapshot({ postId: "p", at: m * MIN, likes: m, comments: 0 });
    expect(await kept(repo, "p")).toEqual([60, 120, 130, 140]);
    await repo.addSnapshot({ postId: "p", at: 200 * MIN, likes: 1, comments: 0 });
    expect(await kept(repo, "p")).toEqual([140, 200]);
  });

  it("ranks exactly as with the full history (random fetch times)", async () => {
    const repo: PostRepo = new PostRepoImpl(await openNodeSql(":memory:"), "owner");
    let seed: number = 7;
    const rnd: () => number = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    for (let k: number = 0; k < 30; k++) {
      const id: string = "p" + k;
      await repo.save(post(id));
      const all: Snapshot[] = [];
      let at: number = 0,
        likes: number = 0;
      for (let i: number = 0; i < 40; i++) {
        at += Math.floor(rnd() * 90 * MIN) + 1; // refresh clicks minutes apart, or hours between checks
        likes += Math.floor(rnd() * 50);
        const s: { postId: string; at: number; likes: number; comments: number } = {
          postId: id,
          at,
          likes,
          comments: Math.floor(likes / 10),
        };
        all.push(s);
        await repo.addSnapshot(s);
        const stored: Snapshot[] = (await repo.snapshotsSince(-1)).get(id)!;
        expect(perHour(post(id), stored, at + MIN)).toBe(perHour(post(id), all, at + MIN));
      }
    }
  });

  it("migration 0007 trims old databases the same way", async () => {
    const migrations: string[] = loadMigrations();
    const database: Database = new SqliteProvider(new DatabaseSync(":memory:"));
    await migrate(database, migrations.slice(0, 6));
    for (const m of [0, 60, 120, 130, 140])
      await database.run("INSERT INTO snapshots VALUES (?,?,?,?)", "p", m * MIN, m, 0);
    await migrate(database, migrations.slice(0, 7));
    expect((await database.all("SELECT at FROM snapshots ORDER BY at")).map((r) => Number(r.at) / MIN)).toEqual([
      60, 120, 130, 140,
    ]);
  });
});

describe("housekeeping: tables that grow are pruned", () => {
  const DAY = 86_400_000;
  it("api_calls: rows older than the cut go, the limiter's window stays", async () => {
    const db: Database = await openNodeSql(":memory:");
    const calls: CallLogRepo = new CallLogRepoImpl(db, "owner");
    for (const d of [5, 3, 1, 0]) await calls.add("m", 100 * DAY - d * DAY);
    await calls.prune(100 * DAY - 2 * DAY);
    expect(await calls.count("m", 0)).toBe(2);
  });

  it("source_stats: old readings go, the newest one before the cut stays as the 'before' value", async () => {
    const db: Database = await openNodeSql(":memory:");
    const stats: SourceStatsRepo = new SourceStatsRepoImpl(db, "owner");
    const now: number = 100 * DAY;
    for (const d of [30, 20, 10, 9, 2, 0]) await stats.add("account:a", now - d * DAY, 1000 - d);
    await stats.add("account:b", now - 40 * DAY, 50); // only old readings: the newest stays
    await stats.add("account:b", now - 30 * DAY, 60);
    await stats.prune(now - 8 * DAY);
    const left: string[] = (await db.all("SELECT source_id, at FROM trend_source_stats ORDER BY source_id, at")).map(
      (r) => `${r.source_id}@${(now - Number(r.at)) / DAY}`,
    );
    expect(left).toEqual(["account:a@9", "account:a@2", "account:a@0", "account:b@30"]);
    expect((await stats.growth(now - 7 * DAY))[0]).toEqual({
      sourceId: "account:a",
      followers: 1000,
      before: 998,
      beforeAt: now - 2 * DAY,
    });
  });

  it("backfills 0011_db_cleanup and keeps social_posts / social_post_metrics consistent", async () => {
    const migrations: string[] = loadMigrations();
    const beforeCleanup: Database = new SqliteProvider(new DatabaseSync(":memory:"));
    await migrate(beforeCleanup, migrations.slice(0, 10));
    const t0: number = 1_700_000_000_000;
    const pubJson: string = JSON.stringify({
      id: "pub-1",
      resultIds: ["r1"],
      caption: "Studio post",
      hashtags: [],
      altText: "",
      locationId: null,
      collaborators: [],
      platforms: ["instagram"],
      mode: "schedule",
      scheduledAt: t0 + 60_000,
      status: "published",
      results: [{ platform: "instagram", ok: true, id: "ig-media-1", permalink: "https://ig/p/1" }],
      publishedAt: t0,
      createdAt: t0 - 10_000,
      updatedAt: t0 + 5_000,
    });
    await beforeCleanup.run("INSERT INTO publications VALUES (?, ?, ?, ?)", "pub-1", pubJson, "published", t0 - 10_000);
    await beforeCleanup.run(
      "INSERT INTO hashtags (name, ig_id, created_at, used_at) VALUES (?,?,?,?)",
      "cat",
      "123",
      t0,
      t0,
    );
    await beforeCleanup.run(
      "INSERT INTO post_metrics VALUES (?,?,?,?,?,?,?,?,?,?)",
      "pub-1",
      t0 + 3_600_000,
      "ig-media-1",
      500,
      40,
      5,
      10,
      2,
      800,
      null,
    );
    await beforeCleanup.run(
      "INSERT INTO post_metrics VALUES (?,?,?,?,?,?,?,?,?,?)",
      "pub-2",
      t0 + 3_600_000,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      "missing link",
    );
    await beforeCleanup.run(
      "INSERT INTO post_dashboard_snapshots VALUES (?,?,?,?,?)",
      "instagram",
      "ig-media-1",
      Math.floor((t0 + 7_200_000) / 3_600_000),
      t0 + 7_200_000,
      JSON.stringify({ likes: 55, comments: 8 }),
    );
    await beforeCleanup.run(
      "INSERT INTO post_dashboard_snapshots VALUES (?,?,?,?,?)",
      "instagram",
      "native-9",
      Math.floor((t0 + 7_200_000) / 3_600_000),
      t0 + 7_200_000,
      JSON.stringify({ likes: 12 }),
    );

    await migrate(beforeCleanup, migrations.slice(0, 11));

    const pubRow: { scheduled_at: number; updated_at: number } | undefined = (await beforeCleanup.get(
      "SELECT scheduled_at, updated_at FROM studio_publications WHERE id = 'pub-1'",
    )) as { scheduled_at: number; updated_at: number } | undefined;
    expect(pubRow).toEqual({ scheduled_at: t0 + 60_000, updated_at: t0 + 5_000 });

    const tagRow: { platform: string; name: string } | undefined = (await beforeCleanup.get(
      "SELECT platform, name FROM hashtag_quota WHERE name = 'cat'",
    )) as { platform: string; name: string } | undefined;
    expect(tagRow).toEqual({ platform: "instagram", name: "cat" });

    const socialRows: { platform: string; post_id: string; publication_id: string | null }[] = (await beforeCleanup.all(
      "SELECT platform, post_id, publication_id FROM social_posts ORDER BY post_id",
    )) as { platform: string; post_id: string; publication_id: string | null }[];
    expect(socialRows).toEqual([
      { platform: "instagram", post_id: "ig-media-1", publication_id: "pub-1" },
      { platform: "instagram", post_id: "native-9", publication_id: null },
    ]);

    const idx: { name: string } | undefined = (await beforeCleanup.get(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'api_calls_at'",
    )) as { name: string } | undefined;
    expect(idx?.name).toBe("api_calls_at");

    // Advance to latest schema before exercising live repositories
    await migrate(beforeCleanup, migrations);

    // Verify repos preserve publication_id, handle mediaId=null, merge history, and prune only dashboard rows
    const pubRepo: PublicationRepoImpl = new PublicationRepoImpl(beforeCleanup, "owner");
    const dashRepo: AnalyticsRepo = new AnalyticsRepo(beforeCleanup, "owner");
    const metricsRepo: MetricsRepoImpl = new MetricsRepoImpl(beforeCleanup, "owner");
    const savedPub: Publication = {
      id: "pub-3",
      resultIds: ["r3"],
      caption: "New studio post",
      hashtags: [],
      altText: "",
      locationId: null,
      collaborators: [],
      aiLabel: true,
      paidPartnership: false,
      offerId: null,
      platforms: ["instagram"],
      mode: "schedule",
      scheduledAt: t0 + 120_000,
      status: "published",
      results: [{ platform: "instagram", ok: true, id: "ig-media-3", permalink: "https://ig/p/3" }],
      publishedAt: t0 + 10_000,
      createdAt: t0,
      updatedAt: t0 + 10_000,
      version: 0,
    };
    await pubRepo.save(savedPub);
    await dashRepo.record(
      "instagram",
      [
        {
          id: "ig-media-3",
          title: "New studio post",
          publishedAt: t0 + 10_000,
          url: "https://ig/p/3",
          thumbnail: null,
          counts: { likes: 99 },
        },
      ],
      t0 + 10_800_000,
    );
    const linkRow: { publication_id: string | null } | undefined = (await beforeCleanup.get(
      "SELECT publication_id FROM social_posts WHERE platform = 'instagram' AND post_id = 'ig-media-3'",
    )) as { publication_id: string | null } | undefined;
    expect(linkRow?.publication_id).toBe("pub-3");

    const loadedMetrics: { publicationId: string; mediaId: string | null; error: string | null }[] = (
      await metricsRepo.list()
    ).map((m) => ({
      publicationId: m.publicationId,
      mediaId: m.mediaId,
      error: m.error,
    }));
    expect(loadedMetrics).toEqual([
      { publicationId: "pub-1", mediaId: "ig-media-1", error: null },
      { publicationId: "pub-2", mediaId: null, error: "missing link" },
    ]);

    const history: Awaited<ReturnType<typeof dashRepo.history>> = await dashRepo.history(
      "instagram",
      ["ig-media-1"],
      t0,
    );
    expect(history.get("ig-media-1")?.length).toBe(2);

    await dashRepo.prune(t0 + 10_000_000);
    const remaining: { source: string }[] = (await beforeCleanup.all(
      "SELECT source FROM social_post_metrics ORDER BY source, at",
    )) as { source: string }[];
    expect(remaining.some((r) => r.source === "insights_job")).toBe(true);
    expect(remaining.filter((r) => r.source === "analytics").length).toBe(1);
  });

  it("backfills 0012_studio_idea_slides and round-trips CandidateRepoImpl", async () => {
    const migrations: string[] = loadMigrations();
    const db: Database = new SqliteProvider(new DatabaseSync(":memory:"));
    await migrate(db, migrations.slice(0, 11));
    const t0: number = 1_700_000_000_000;
    const legacyCandidate: Candidate = {
      id: "idea-1",
      postId: "post-1",
      mediaIndex: 1,
      media: [
        { type: "IMAGE", url: "https://ig/1.jpg", thumbnailUrl: "https://ig/1-t.jpg" },
        { type: "VIDEO", url: null, thumbnailUrl: "https://ig/2-t.jpg" },
      ],
      ideas: [
        {
          kind: "image",
          brief: {
            pose: "smiling",
            outfit: "linen dress",
            setting: "cafe",
            lighting: "morning",
            camera: "chest up",
            mood: "warm",
          },
          prompt: "Candid morning cafe photo",
          draft: { caption: "Coffee time", hashtags: ["coffee"], altText: "Woman at cafe" },
          at: t0 + 1000,
        },
        null,
      ],
      status: "prompted",
      error: "retry later",
      createdAt: t0,
    };
    await db.run(
      "INSERT INTO studio_ideas VALUES (?,?,?,?,?)",
      legacyCandidate.id,
      legacyCandidate.postId,
      JSON.stringify(legacyCandidate),
      legacyCandidate.status,
      legacyCandidate.createdAt,
    );

    await migrate(db, migrations.slice(0, 12));

    const slides: {
      media_index: number;
      prompt_kind: string | null;
      scene_description: string | null;
      post_copy_draft: string | null;
    }[] = (await db.all(
      "SELECT media_index, prompt_kind, scene_description, post_copy_draft FROM studio_idea_slides WHERE idea_id = 'idea-1' ORDER BY media_index",
    )) as {
      media_index: number;
      prompt_kind: string | null;
      scene_description: string | null;
      post_copy_draft: string | null;
    }[];
    expect(slides).toHaveLength(2);
    expect(slides[0]?.prompt_kind).toBe("image");
    expect(slides[0]?.scene_description).toContain("linen dress");
    expect(slides[0]?.post_copy_draft).toContain("Coffee time");
    expect(slides[1]).toEqual({
      media_index: 1,
      prompt_kind: null,
      scene_description: null,
      post_copy_draft: null,
    });

    // The repo reads today's schema (0023 adds studio_idea_slides.preset_id), so bring the database up to date first.
    await migrate(db, migrations);
    const repo: CandidateRepoImpl = new CandidateRepoImpl(db, "owner");
    expect(await repo.find("idea-1")).toEqual(legacyCandidate);
    expect(await repo.list()).toEqual([legacyCandidate]);

    // Update to shrink slides and verify stale slide row is removed
    const shrunk: Candidate = {
      ...legacyCandidate,
      mediaIndex: 0,
      media: [legacyCandidate.media[0]!],
      ideas: [legacyCandidate.ideas[0]!],
      error: null,
    };
    await repo.save(shrunk);
    expect(await repo.find("idea-1")).toEqual(shrunk);
    expect(
      ((await db.get("SELECT COUNT(*) AS n FROM studio_idea_slides WHERE idea_id = 'idea-1'")) as { n: number }).n,
    ).toBe(1);
  });

  it("backfills 0015_normalize_studio_publications (carousel order, targets, social_posts link, remove)", async () => {
    const migrations: string[] = loadMigrations();
    const db: Database = new SqliteProvider(new DatabaseSync(":memory:"));
    await migrate(db, migrations.slice(0, 14));
    const t0: number = 1_700_000_000_000;
    const carousel: Publication = {
      id: "pub-carousel",
      resultIds: ["asset-b", "asset-a", "asset-c"],
      caption: "Summer carousel",
      hashtags: ["summer", "ootd"],
      altText: "Three outfits",
      locationId: "loc-1",
      collaborators: ["friend1"],
      aiLabel: true,
      paidPartnership: false,
      offerId: null,
      platforms: ["facebook", "instagram"],
      mode: "schedule",
      format: PublicationFormat.CAROUSEL,
      scheduledAt: t0 + 60_000,
      status: "published",
      results: [
        { platform: "facebook", ok: false, error: "Page token expired" },
        { platform: "instagram", ok: true, id: "ig-car-1", permalink: "https://ig/p/car1" },
      ],
      publishedAt: t0 + 120_000,
      createdAt: t0,
      updatedAt: t0 + 120_000,
      version: 0,
    };
    await db.run(
      "INSERT INTO studio_publications (id, data, status, created_at, scheduled_at, updated_at) VALUES (?,?,?,?,?,?)",
      carousel.id,
      JSON.stringify(carousel),
      carousel.status,
      carousel.createdAt,
      carousel.scheduledAt,
      carousel.updatedAt,
    );

    await migrate(db, migrations);

    const cols: { name: string }[] = (await db.all("PRAGMA table_info(studio_publications)")) as { name: string }[];
    expect(cols.some((c) => c.name === "data")).toBe(false);
    expect(cols.some((c) => c.name === "platform_extra")).toBe(true);

    const repo: PublicationRepoImpl = new PublicationRepoImpl(db, "owner");
    expect(await repo.find("pub-carousel")).toEqual(carousel);
    expect(await repo.list()).toEqual([carousel]);

    const updated: Publication = { ...carousel, status: "failed", updatedAt: t0 + 200_000 };
    expect(await repo.saveIfUnchanged(carousel, updated)).toEqual({ ...updated, version: 1 });
    expect(await repo.saveIfUnchanged(carousel, updated)).toBeNull();

    await repo.remove("pub-carousel");
    expect(await repo.find("pub-carousel")).toBeNull();
    expect(
      (
        (await db.get("SELECT COUNT(*) AS n FROM studio_publication_assets WHERE publication_id = 'pub-carousel'")) as {
          n: number;
        }
      ).n,
    ).toBe(0);
    expect(
      (
        (await db.get(
          "SELECT COUNT(*) AS n FROM studio_publication_targets WHERE publication_id = 'pub-carousel'",
        )) as { n: number }
      ).n,
    ).toBe(0);
  });

  it("uses targeted indexes on hot queries and joins (EXPLAIN QUERY PLAN)", async () => {
    const db: Database = await openNodeSql(":memory:");
    const planOf: (sql: string, ...params: (string | number)[]) => Promise<string> = async (sql, ...params) =>
      ((await db.all(`EXPLAIN QUERY PLAN ${sql}`, ...params)) as { detail: string }[])
        .map((row) => row.detail)
        .join(" | ");

    // CandidateRepoImpl.find: PK lookup + slide PK prefix lookup (no full table scan)
    const findIdeaPlan: string = await planOf(
      `SELECT i.id, s.media_index FROM studio_ideas i LEFT JOIN studio_idea_slides s ON s.persona_id = i.persona_id AND s.idea_id = i.id WHERE i.persona_id = ? AND i.id = ? ORDER BY s.media_index`,
      "owner",
      "idea-1",
    );
    expect(findIdeaPlan).toContain("sqlite_autoindex_studio_ideas_1");
    expect(findIdeaPlan).toContain("sqlite_autoindex_studio_idea_slides_1");

    // CandidateRepoImpl.list: created_at index + slide PK prefix lookup
    const listIdeasPlan: string = await planOf(
      `SELECT i.id, s.media_index FROM studio_ideas i LEFT JOIN studio_idea_slides s ON s.persona_id = i.persona_id AND s.idea_id = i.id WHERE i.persona_id = ? ORDER BY i.created_at DESC, i.id, s.media_index`,
      "owner",
    );
    expect(listIdeasPlan).toContain("studio_ideas_created_at");
    expect(listIdeasPlan).toContain("sqlite_autoindex_studio_idea_slides_1");

    // MetricsRepoImpl.list: partial index covers filter and sort order
    const metricsPlan: string = await planOf(
      `SELECT publication_id, at, post_id FROM social_post_metrics WHERE persona_id = ? AND source = 'insights_job' ORDER BY publication_id, at, post_id`,
      "owner",
    );
    expect(metricsPlan).toContain("social_post_metrics_insights");
    expect(metricsPlan).not.toContain("USE TEMP B-TREE FOR ORDER BY");

    // AnalyticsRepo.prune: partial social_feed index
    const prunePlan: string = await planOf(
      `DELETE FROM social_post_metrics WHERE persona_id = ? AND source = 'analytics' AND at < ?`,
      "owner",
      1_700_000_000_000,
    );
    expect(prunePlan).toContain("social_post_metrics_analytics_at");

    // SourceRepoImpl.list: kind/name index covers ORDER BY
    const sourcesPlan: string = await planOf(
      `SELECT id, kind, name FROM trend_sources WHERE persona_id = ? ORDER BY kind, name`,
      "owner",
    );
    expect(sourcesPlan).toContain("trend_sources_kind_name");
    expect(sourcesPlan).not.toContain("USE TEMP B-TREE FOR ORDER BY");

    // PublicationRepoImpl.find: PK lookup + asset/target PK prefix lookups
    const findPubPlan: string = await planOf(
      `SELECT p.id, a.asset_id, t.platform FROM studio_publications p
       LEFT JOIN studio_publication_assets a ON a.persona_id = p.persona_id AND a.publication_id = p.id
       LEFT JOIN studio_publication_targets t ON t.persona_id = p.persona_id AND t.publication_id = p.id
       WHERE p.persona_id = ? AND p.id = ? ORDER BY a.position, t.platform`,
      "owner",
      "pub-1",
    );
    expect(findPubPlan).toContain("sqlite_autoindex_studio_publications_1");
    expect(findPubPlan).toContain("sqlite_autoindex_studio_publication_assets_1");
    expect(findPubPlan).toContain("sqlite_autoindex_studio_publication_targets_1");

    // api_calls countAll(since) uses a covering index; prune(before) seeks via api_calls_at
    const callsPlan: string = await planOf(
      `SELECT model, COUNT(*) FROM api_calls WHERE persona_id = ? AND at >= ? GROUP BY model`,
      "owner",
      0,
    );
    expect(callsPlan).toContain("COVERING INDEX");
    const pruneCallsPlan: string = await planOf(`DELETE FROM api_calls WHERE persona_id = ? AND at < ?`, "owner", 0);
    expect(pruneCallsPlan).toContain("api_calls_at");

    // Every-minute cron: which personas have a post due or stuck (index-only, across personas)
    const duePlan: string = await planOf(
      `SELECT persona_id FROM studio_publications /* all personas */ WHERE status = 'scheduled' AND scheduled_at <= ?
       UNION SELECT persona_id FROM studio_publications /* all personas */ WHERE status = 'publishing' AND updated_at < ?`,
      0,
      0,
    );
    expect(duePlan).not.toMatch(/SCAN studio_publications(?! USING COVERING)/);
  });
});

describe("YouTube Data API client", () => {
  const credentials: YoutubeCredentials = {
    token: "expired",
    clientId: "example-id",
    clientSecret: "example-secret",
    refreshToken: "example-refresh",
  };

  it("never reads third-party keys from the environment", () => {
    const config: ReturnType<typeof configFrom> = configFrom({
      META_ACCESS_TOKEN: "env-meta",
      GEMINI_API_KEY: "env-gemini",
      YOUTUBE_ACCESS_TOKEN: "env-youtube",
      CLOUDFLARE_API_TOKEN: "env-cloudflare",
    });
    expect(JSON.stringify(config)).not.toMatch(/env-(meta|gemini|youtube|cloudflare)/);
  });
  const endpoint: string = "https://oauth2.googleapis.com/token";

  it("renews one expired token for parallel requests and reuses it across YouTube APIs", async () => {
    const exchanges: Request[] = [];
    const sent: string[] = [];
    const client: YoutubeClient = new YoutubeClientImpl(credentials, async (input, init) => {
      const request: Request = new Request(input, init);
      if (request.url === endpoint) {
        exchanges.push(request);
        return Response.json({ access_token: "fresh", expires_in: 3600 });
      }
      const auth: string = request.headers.get("authorization") ?? "";
      sent.push(auth);
      return auth === "Bearer fresh" ? Response.json({ items: [] }) : new Response(null, { status: 401 });
    });
    await Promise.all([client.get("channels"), client.get("videos")]);
    await client.report({ ids: "channel==MINE" });
    expect(exchanges).toHaveLength(1);
    const request: Request = exchanges[0]!;
    expect(request.method).toBe("POST");
    expect(request.redirect).toBe("error");
    expect(Object.fromEntries(new URLSearchParams(await request.text()))).toEqual({
      grant_type: "refresh_token",
      client_id: "example-id",
      client_secret: "example-secret",
      refresh_token: "example-refresh",
    });
    expect(sent).toEqual(["Bearer expired", "Bearer expired", "Bearer fresh", "Bearer fresh", "Bearer fresh"]);
  });

  it("starts with refresh credentials alone and renews before the cached token expires", async () => {
    let exchanges: number = 0;
    const client: YoutubeClient = new YoutubeClientImpl({ ...credentials, token: "" }, async (input) => {
      if (String(input) === endpoint) {
        exchanges++;
        return Response.json({ access_token: "new" + exchanges, expires_in: 3600 });
      }
      return Response.json({ items: [] });
    });
    expect(client.configured).toBe(true);
    const now: number = Date.now();
    const clock: ReturnType<typeof vi.spyOn> = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      await client.get("channels");
      await client.get("videos");
      expect(exchanges).toBe(1);
      vi.mocked(Date.now).mockReturnValue(now + 3550000);
      await client.get("channels");
      expect(exchanges).toBe(2);
    } finally {
      clock.mockRestore();
    }
  });

  it("retries once on 401 and never renews on quota failures", async () => {
    for (const status of [401, 403]) {
      let calls: number = 0;
      const client: YoutubeClient = new YoutubeClientImpl(credentials, async (input) => {
        calls++;
        if (String(input) === endpoint) return Response.json({ access_token: "fresh", expires_in: 3600 });
        return Response.json({ error: { errors: [{ reason: "quotaExceeded" }] } }, { status });
      });
      await expect(client.check()).rejects.toThrow(status === 401 ? "rejected the renewed" : "exhausted");
      expect(calls).toBe(status === 401 ? 3 : 1);
    }
  });

  it("clears failed refreshes and keeps private Google error details out of Settings", async () => {
    let attempts: number = 0;
    const client: YoutubeClient = new YoutubeClientImpl({ ...credentials, token: "" }, async (input) => {
      if (String(input) !== endpoint) return Response.json({ items: [] });
      attempts++;
      if (attempts === 1)
        return Response.json({ error: "invalid_grant", error_description: "private details" }, { status: 400 });
      return Response.json({ access_token: "new", expires_in: 3600 });
    });
    const first: Promise<string> = client.check();
    await expect(first).rejects.toThrow("YOUTUBE_REFRESH_TOKEN");
    await expect(first).rejects.not.toThrow("private details");
    await expect(client.get("videos")).resolves.toEqual({ items: [] });
  });

  it.each([
    ["SERVICE_DISABLED", "details", "Enable YouTube Data API v3"],
    ["ACCESS_TOKEN_SCOPE_INSUFFICIENT", "details", "youtube.readonly"],
    ["quotaExceeded", "errors", "exhausted"],
    ["rateLimitExceeded", "errors", "Wait before retrying"],
    ["unrecognized", "errors", "without a recognized reason"],
  ])("explains %s without forwarding Google's response body", async (reason, field, explanation) => {
    const error: JsonObject = {
      message: "private details",
      [field]: [{ reason }],
    };
    const client: YoutubeClient = new YoutubeClientImpl("example", async () =>
      Response.json({ error }, { status: 403 }),
    );
    const check: Promise<string> = client.check();
    await expect(check).rejects.toThrow("YouTube channels (HTTP 403)");
    await expect(check).rejects.toThrow(explanation);
    await expect(check).rejects.not.toThrow("private details");
  });

  const video: Blob = new Blob(["sample"], { type: "video/mp4" });
  const metadata: YoutubeVideoMetadata = {
    snippet: { title: "Sample", description: "Test" },
    status: { privacyStatus: "private" },
  };

  it("posts JSON and sends video bytes only to the upload session", async () => {
    const requests: Request[] = [];
    const location: string = "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=example";
    const client: YoutubeClient = new YoutubeClientImpl("example", async (input, init) => {
      const request: Request = new Request(input, init);
      requests.push(request);
      if (request.headers.has("x-upload-content-length")) return new Response(null, { headers: { location } });
      return Response.json({ id: "result" });
    });
    expect(client.configured).toBe(true);
    await client.post("playlists", { snippet: metadata.snippet }, { part: "snippet" });
    expect(await client.uploadVideo(video, metadata)).toBe("result");
    expect(requests.map((request) => request.method)).toEqual(["POST", "POST", "PUT"]);
    for (const request of requests) {
      expect(request.headers.get("authorization")).toBe("Bearer example");
      expect(request.redirect).toBe("manual");
    }
    expect(requests[0]?.url).toBe("https://www.googleapis.com/youtube/v3/playlists?part=snippet");
    expect(await requests[0]?.json()).toEqual({ snippet: metadata.snippet });
    expect(requests[1]?.url).toContain("/upload/youtube/v3/videos?uploadType=resumable");
    expect(await requests[1]?.json()).toEqual(metadata);
    expect(requests[2]?.url).toBe(location);
    expect(requests[2]?.headers.get("content-type")).toBe("video/mp4");
    expect(await requests[2]?.text()).toBe("sample");
  });

  it("rejects an untrusted session URL before forwarding credentials", async () => {
    let calls: number = 0;
    const client: YoutubeClient = new YoutubeClientImpl("example", async () => {
      calls++;
      return new Response(null, { headers: { location: "https://example.org/upload/youtube/v3/videos" } });
    });
    await expect(client.uploadVideo(video, metadata)).rejects.toThrow(YoutubeError);
    expect(calls).toBe(1);
  });
});
