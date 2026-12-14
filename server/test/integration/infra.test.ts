import type { JsonValue } from "../../src/modules/shared/domain/valueobject/json-value";
import { describe, expect, it } from "vitest";
import { parseEnv } from "../../src/modules/shared/infra/config/config";
import { GeminiClient } from "../../src/modules/shared/infra/client/gemini-client";
import { pacificDayStart, RateLimiter } from "../../src/modules/shared/infra/client/rate-limiter";
import { MetaGraph } from "../../src/modules/shared/infra/client/meta-graph";
import { MetaTrendFeed, parsePost } from "../../src/modules/trends";
import { MetaInsights, InstagramPublisher, FacebookPublisher } from "../../src/modules/publishing";
import { PublicationFormat } from "../../src/modules/publishing";
import { parseName } from "../../src/modules/settings/infra/persistence/persona";
import { SqliteCallLog } from "../../src/modules/shared/infra/persistence/sqlite-call-log";
import type { Sql } from "../../src/modules/shared/infra/persistence/sqlite";
import { SqliteHashtagCache, SqlitePostRepo, SqliteSourceStatsRepo } from "../../src/modules/trends";
import { loadMigrations } from "../../src/modules/shared/infra/persistence/node-db";
import { perHour } from "../../src/modules/trends";
import type { Post, Snapshot } from "../../src/modules/trends";
import { openNodeSql } from "../../src/modules/shared/infra/persistence/node-db";
import { QuotaExhausted } from "../../src/modules/shared/domain/valueobject/quota-exhausted";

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
    const carousel: import("../../src/modules/trends/index").FetchedPost = parsePost(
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
    const reel: import("../../src/modules/trends/index").FetchedPost = parsePost(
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
    const body:
      | string
      | number
      | boolean
      | import("../../src/modules/shared/domain/valueobject/json-value").JsonObject
      | JsonValue[]
      | { error: { message: string } }
      | null = hit ? hit[1] : { error: { message: "no route" } };
    return new Response(JSON.stringify(body), {
      status: hit ? 200 : 400,
      headers: { "x-app-usage": '{"call_count":12}' },
    });
  }) as object as typeof fetch;
}

describe("Meta video publishing", () => {
  const video: { readonly url: "https://media.example/clip.mp4"; readonly kind: "video" } = {
    url: "https://media.example/clip.mp4",
    kind: "video",
  } as const;
  const image: { readonly url: "https://media.example/photo.jpg"; readonly kind: "image" } = {
    url: "https://media.example/photo.jpg",
    kind: "image",
  } as const;
  const post: {
    media: { readonly url: "https://media.example/clip.mp4"; readonly kind: "video" }[];
    caption: string;
    altText: string;
    locationId: null;
    collaborators: never[];
  } = { media: [video], caption: "Caption", altText: "Alt text", locationId: null, collaborators: [] };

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
    const publisher: InstagramPublisher = new InstagramPublisher(new MetaGraph("token", "ig", "v21.0", http));
    expect(await publisher.publish({ ...post, format })).toMatchObject({ ok: true, id: "published" });
    expect(calls[0]!.includes("caption=")).toBe(format !== PublicationFormat.STORY);
    expect(calls[0]).not.toContain("alt_text=");
  });

  it.each([
    [PublicationFormat.REEL, "video_reels"],
    [PublicationFormat.STORY, "video_stories"],
  ] as const)("uses the Page token for Facebook's hosted %s transfer", async (format, edge) => {
    const http: typeof fetch = (async (input: string, init?: RequestInit) => {
      const url: import("node:url").URL = new URL(input);
      const body: import("node:url").URLSearchParams = new URLSearchParams(String(init?.body ?? ""));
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
        return Response.json({ success: true });
      }
      return Response.json({ permalink_url: "https://example.test/reel" });
    }) as typeof fetch;
    const publisher: FacebookPublisher = new FacebookPublisher(new MetaGraph("token", "ig", "v21.0", http), "page");
    expect(await publisher.publish({ ...post, format })).toMatchObject({ ok: true, id: "clip" });
  });

  it("publishes a Facebook photo story without also publishing to the feed", async () => {
    const http: typeof fetch = fakeHttp([
      [/page\?fields=access_token/, { access_token: "page-token" }],
      [/page\/photos .*published=false/, { id: "photo" }],
      [/page\/photo_stories photo_id=photo/, { post_id: "story" }],
    ]);
    const publisher: FacebookPublisher = new FacebookPublisher(new MetaGraph("token", "ig", "v21.0", http), "page");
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
    const meta: MetaGraph = new MetaGraph("SECRET", "1", "v21.0", http);
    await meta.get("1", { fields: "username" });
    expect(calls[0]).not.toContain("SECRET");
    expect(auth).toBe("Bearer SECRET");
    await expect(meta.get("1")).rejects.toThrow("rate limit");
  });

  it("caches hashtag ids and enforces 30 per week", async () => {
    const db: import("../../src/modules/shared/infra/persistence/node-sql").NodeSql = await openNodeSql(":memory:");
    const cache: SqliteHashtagCache = new SqliteHashtagCache(db);
    const calls: string[] = [];
    const meta: MetaGraph = new MetaGraph(
      "t",
      "1",
      "v21.0",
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
    const feed: MetaTrendFeed = new MetaTrendFeed(meta, cache, () => now);
    const first: import("../../src/modules/trends/index").FeedPage = await feed.hashtag("ootd", 5);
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
        calls.push(`${init?.method} ${url.replace(/.*v21.0\//, "")} ${init?.body ?? ""}`);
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
      const pub: InstagramPublisher = new InstagramPublisher(new MetaGraph("t", "ig", "v21.0", http), async () => {});
      const r: import("../../src/modules/publishing/index").PlatformResult = await pub.publish({
        format: PublicationFormat.CAROUSEL,
        media: [
          { url: "u1", kind: "image" },
          { url: "u2", kind },
        ],
        caption: "Hi",
        altText: "",
        locationId: null,
        collaborators: ["a"],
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
    const meta: MetaGraph = new MetaGraph("t", "1", "v21.0", http, () => now);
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
    const meta: MetaGraph = new MetaGraph("t", "1", "v21.0", http, () => now, {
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
    const db: import("../../src/modules/shared/infra/persistence/node-sql").NodeSql = await openNodeSql(":memory:");
    const cache: SqliteHashtagCache = new SqliteHashtagCache(db);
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
    const ins: MetaInsights = new MetaInsights(new MetaGraph("t", "ig", "v21.0", http));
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
    const db: import("../../src/modules/shared/infra/persistence/node-sql").NodeSql = await openNodeSql(":memory:");
    let now: number = Date.UTC(2026, 11, 10, 12);
    const waits: number[] = [];
    const limiter: RateLimiter = new RateLimiter(
      new SqliteCallLog(db),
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
    const db: import("../../src/modules/shared/infra/persistence/node-sql").NodeSql = await openNodeSql(":memory:");
    const lim: RateLimiter = new RateLimiter(new SqliteCallLog(db), {});
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const http: typeof fetch = (async (url: string, init?: RequestInit) => {
      seen.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
      return new Response(
        JSON.stringify({
          models: [{ name: "models/gemini-3.5-flash", supportedGenerationMethods: ["generateContent"] }],
        }),
      );
    }) as object as typeof fetch;

    const direct: GeminiClient = new GeminiClient("g-key", lim, http);
    await direct.check();
    expect(seen[0]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1");
    expect(seen[0]!.headers["cf-aig-authorization"]).toBeUndefined();

    const gw: GeminiClient = new GeminiClient(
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
  const { Signer, hashPassword, verifyPassword }: typeof import("../../src/modules/shared/infra/config/secrets") =
    await import("../../src/modules/shared/infra/config/secrets");
  it("hashes passwords with a salt and the APP_SECRET pepper", async () => {
    const h: string = await hashPassword("pass word 1", "pepper");
    expect(h).not.toContain("pass word 1");
    expect(h).not.toBe(await hashPassword("pass word 1", "pepper"));
    expect(await verifyPassword("pass word 1", h, "pepper")).toEqual({ ok: true, rehash: false });
    expect((await verifyPassword("pass word 2", h, "pepper")).ok).toBe(false);
    expect((await verifyPassword("pass word 1", h, "other secret")).ok).toBe(false); // the database alone is not enough
  });
  it("still accepts an old hash made without the pepper, and asks to rehash it", async () => {
    const { b64u }: typeof import("../../src/modules/shared/infra/config/secrets") =
      await import("../../src/modules/shared/infra/config/secrets");
    const salt: Uint8Array<ArrayBuffer> = new Uint8Array(16);
    const key: import("node:crypto").webcrypto.CryptoKey = await crypto.subtle.importKey(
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
    const v: import("../../src/modules/shared/infra/config/secrets").Signer = new Signer("one"),
      other: import("../../src/modules/shared/infra/config/secrets").Signer = new Signer("two");
    const sig: string = await v.sign("a.b");
    expect(await v.verify("a.b", sig)).toBe(true);
    expect(await v.verify("a.c", sig)).toBe(false);
    expect(await other.verify("a.b", sig)).toBe(false);
  });
});

describe("snapshots: only what the ranking needs is kept", () => {
  const MIN: 60000 = 60_000;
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
  const kept: (repo: SqlitePostRepo, id: string) => Promise<number[]> = async (repo: SqlitePostRepo, id: string) =>
    ((await repo.snapshotsSince(-1)).get(id) ?? []).map((s) => s.at / MIN);

  it("keeps the last 30 minutes plus the newest older one", async () => {
    const repo: SqlitePostRepo = new SqlitePostRepo(await openNodeSql(":memory:"));
    await repo.save(post("p"));
    for (const m of [0, 60, 120, 130, 140]) await repo.addSnapshot({ postId: "p", at: m * MIN, likes: m, comments: 0 });
    expect(await kept(repo, "p")).toEqual([60, 120, 130, 140]);
    await repo.addSnapshot({ postId: "p", at: 200 * MIN, likes: 1, comments: 0 });
    expect(await kept(repo, "p")).toEqual([140, 200]);
  });

  it("ranks exactly as with the full history (random fetch times)", async () => {
    const repo: SqlitePostRepo = new SqlitePostRepo(await openNodeSql(":memory:"));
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
    const sql: Sql = await openNodeSql(":memory:");
    for (const m of [0, 60, 120, 130, 140]) await sql.run("INSERT INTO snapshots VALUES (?,?,?,?)", "p", m * MIN, m, 0);
    for (const stmt of loadMigrations()[6]!
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean))
      await sql.exec(stmt);
    expect((await sql.all("SELECT at FROM snapshots ORDER BY at")).map((r) => Number(r.at) / MIN)).toEqual([
      60, 120, 130, 140,
    ]);
  });
});

describe("housekeeping: tables that grow are pruned", () => {
  const DAY: 86400000 = 86_400_000;
  it("api_calls: rows older than the cut go, the limiter's window stays", async () => {
    const db: import("../../src/modules/shared/infra/persistence/node-sql").NodeSql = await openNodeSql(":memory:");
    const calls: SqliteCallLog = new SqliteCallLog(db);
    for (const d of [5, 3, 1, 0]) await calls.add("m", 100 * DAY - d * DAY);
    await calls.prune(100 * DAY - 2 * DAY);
    expect(await calls.count("m", 0)).toBe(2);
  });

  it("source_stats: old readings go, the newest one before the cut stays as the 'before' value", async () => {
    const db: import("../../src/modules/shared/infra/persistence/node-sql").NodeSql = await openNodeSql(":memory:");
    const stats: SqliteSourceStatsRepo = new SqliteSourceStatsRepo(db);
    const now: number = 100 * DAY;
    for (const d of [30, 20, 10, 9, 2, 0]) await stats.add("account:a", now - d * DAY, 1000 - d);
    await stats.add("account:b", now - 40 * DAY, 50); // only old readings: the newest stays
    await stats.add("account:b", now - 30 * DAY, 60);
    await stats.prune(now - 8 * DAY);
    const left: string[] = (await db.all("SELECT source_id, at FROM source_stats ORDER BY source_id, at")).map(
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
});
