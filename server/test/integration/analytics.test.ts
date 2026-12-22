import { YoutubeClientImpl } from "@/plugins/youtube/youtube-client-impl";
import { testContainer, testPlatform } from "../support/test-platform";
import { TiktokClientImpl } from "@/plugins/tiktok/tiktok-client-impl";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { makeApp } from "@/app/app";
import { type Container } from "@/app/build";
import { localRuntime } from "@/app/container";
import type { Runtime } from "@/app/runtime";
import { AnalyticsService, AnalyticsRepo, type AnalyticsSource } from "@/modules/publishing";
import type { AnalyticsPost, AnalyticsView } from "@/modules/publishing/domain/valueobject/analytics-post";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { MetaClientImpl } from "@/plugins/meta/meta-client-impl";
import { MetaAnalyticsSource } from "@/plugins/meta/meta-analytics-source";
import { TiktokAnalyticsSource } from "@/plugins/tiktok/tiktok-analytics-source";
import { YoutubeAnalyticsSource } from "@/plugins/youtube/youtube-analytics-source";
import { FakeClock, HOUR, readJson, testConfig } from "../support/helpers";

it("lists connected platform posts, preserves chart readings, and normalizes provider metrics", async () => {
  const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-dashboard-")));
  const runtime: Runtime = await localRuntime(config, ":memory:");
  const container: Container = testContainer(config, runtime);
  const clock: FakeClock = new FakeClock();
  let emptyInstagram: boolean = false;
  let failYoutube: boolean = false;
  let denyReport: boolean = false;
  let likes: number = 3;
  let allowInsights: boolean = true;
  const metaClient: MetaClientImpl = new MetaClientImpl(
    "meta-test-token",
    "ig-account",
    "v26.0",
    async (input, init) => {
      const url: URL = new URL(String(input));
      const fields: string = url.searchParams.get("fields") ?? "";
      if (url.pathname.endsWith("/ig-account/media")) {
        if (emptyInstagram) return Response.json({ data: [] });
        if (!allowInsights && fields.includes("insights"))
          return Response.json({ error: { message: "Missing insights permission" } }, { status: 403 });
        if (allowInsights) expect(fields).toContain("insights.metric(views,reach,saved,shares)");
        const older: boolean = url.searchParams.get("after") === "older";
        return Response.json({
          data: [
            {
              id: older ? "ig-older" : "ig-1",
              caption: "Instagram post",
              timestamp: "2024-11-21T06:38:27+0000",
              like_count: likes,
              comments_count: 0,
              ...(allowInsights ? { insights: { data: [{ name: "views", values: [{ value: likes * 10 }] }] } } : {}),
            },
          ],
          ...(older ? {} : { paging: { next: "private-url", cursors: { after: "older" } } }),
        });
      }
      if (url.pathname.endsWith("/fb-page")) return Response.json({ access_token: "page-test-token" });
      expect(url.pathname).toMatch(/\/fb-page\/published_posts$/);
      expect(fields).toContain("insights.metric(post_media_view)");
      expect(fields).toContain("reactions.type(LIKE).limit(0).summary(true).as(like_reactions)");
      expect(fields).not.toContain(".as(likes)");
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer page-test-token");
      return Response.json({
        data: [
          {
            id: "fb-1",
            message: "Facebook post",
            created_time: "2024-12-09T17:16:17+0000",
            like_reactions: { summary: { total_count: 5 } },
            reactions: { summary: { total_count: 9 } },
            insights: { data: [{ name: "post_media_view", total_value: { value: 0 } }] },
          },
        ],
      });
    },
  );
  const sources: AnalyticsSource[] = [
    new MetaAnalyticsSource("instagram", metaClient, "fb-page"),
    new MetaAnalyticsSource("facebook", metaClient, "fb-page"),
    new YoutubeAnalyticsSource(
      new YoutubeClientImpl("youtube-test-token", async (input, init) => {
        const url: URL = new URL(String(input));
        expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer youtube-test-token");
        if (url.pathname.endsWith("/reports")) {
          if (denyReport)
            return Response.json({ error: { details: [{ reason: "SERVICE_DISABLED" }] } }, { status: 403 });
          expect(url.hostname).toBe("youtubeanalytics.googleapis.com");
          expect(url.searchParams.get("startDate")).toBe("2025-01-01");
          expect(url.searchParams.get("filters")).toBe("video==video-1");
          expect(url.searchParams.get("dimensions")).toBe("day");
          return Response.json({
            columnHeaders: ["day", "likes", "views", "comments", "shares"].map((name) => ({ name })),
            rows: [
              ["2024-12-31", 1, 100, 0, 0],
              ["2025-01-01", 2, 4, 0, 1],
              ["2025-01-02", 0, 3, 1, 0],
            ],
          });
        }
        if (url.pathname.endsWith("/channels")) {
          if (failYoutube) throw new Error("private failure");
          expect(url.searchParams.get("mine")).toBe("true");
          return Response.json({ items: [{ contentDetails: { relatedPlaylists: { uploads: "uploads" } } }] });
        }
        if (url.pathname.endsWith("/playlistItems")) {
          expect(url.searchParams.get("playlistId")).toBe("uploads");
          return Response.json({ items: [{ contentDetails: { videoId: "video-1" } }] });
        }
        expect(url.searchParams.get("id")).toBe("video-1");
        return Response.json({
          items: [
            {
              id: "video-1",
              snippet: { title: "YouTube video", publishedAt: "2025-01-02T02:00:00Z" },
              statistics: { viewCount: "7" },
            },
          ],
        });
      }),
    ),
    new TiktokAnalyticsSource(
      new TiktokClientImpl("test", async (url, init) => {
        expect(String(url)).toContain("/v2/video/list/");
        expect(init?.method).toBe("POST");
        expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer test");
        return Response.json({
          error: { code: "ok" },
          data: {
            videos: [
              { id: "tt-1", create_time: 1700000000, view_count: 10, like_count: 2, comment_count: 0, share_count: 1 },
            ],
          },
        });
      }),
    ),
  ];
  const repo: AnalyticsRepo = new AnalyticsRepo(runtime.database, "owner");
  container.analyticsService = new AnalyticsService(sources, repo, clock, 90);
  await testPlatform(container).accountService.setOwnerAccount("owner@example.com", "correct horse");
  const app: ReturnType<typeof makeApp> = makeApp(testPlatform(container));
  const base: string = "/api/analytics";
  expect((await app.request(`${base}/instagram`)).status).toBe(401);
  const headers: Record<string, string> = {
    cookie:
      "aip_session=" +
      (await testPlatform(container).accountService.login("owner@example.com", "correct horse")).session!.token,
  };
  const load: (path: string) => Promise<AnalyticsView> = async (path) =>
    readJson(await app.request(`${base}/${path}`, { headers }));
  const refresh: (platform: string) => Promise<{ synced: number }> = async (platform) =>
    readJson(await app.request(`${base}/${platform}/refresh`, { method: "POST", headers }));

  // DB-only read before first sync returns empty (no live platform call)
  expect(await load("instagram")).toEqual({ posts: [], next: null });

  const cached: AnalyticsPost = {
    id: "obsolete",
    title: "Old post",
    url: null,
    thumbnail: null,
    publishedAt: null,
    counts: { likes: 1 },
  };
  await repo.record("instagram", [cached], clock.now());
  await repo.record("facebook", [cached], clock.now());
  await refresh("instagram");
  expect((await load("instagram")).posts.map((item) => item.id)).toEqual(["ig-1"]);
  expect((await load("facebook")).posts.map((item) => item.id)).toEqual(["obsolete"]);
  const missing: Record<string, null> = { reach: null, saved: null, reactions: null, shares: null };
  const first: AnalyticsView = await load("instagram");
  expect(first.posts[0]?.publishedAt).toBe(Date.UTC(2024, 10, 21, 6, 38, 27));
  expect(first.posts[0]?.history).toEqual([
    { at: clock.now(), counts: { ...missing, likes: 3, comments: 0, views: 30 } },
  ]);

  // Changing upstream likes does NOT affect DB-only GET until refresh is called
  likes = 4;
  clock.advance(1_000);
  expect((await load("instagram")).posts[0]?.history[0]?.counts.likes).toBe(3);

  await refresh("instagram");
  expect((await load("instagram")).posts[0]?.history).toEqual([
    { at: clock.now(), counts: { ...missing, likes: 4, comments: 0, views: 40 } },
  ]);
  likes = 6;
  clock.advance(HOUR);
  await refresh("instagram");
  expect((await load("instagram")).posts[0]?.history.map((point) => point.counts.likes)).toEqual([4, 6]);
  allowInsights = false;
  likes = 7;
  await refresh("instagram");
  clock.advance(HOUR);
  await refresh("instagram");
  const post: AnalyticsView["posts"][number] | undefined = (await load("instagram")).posts[0];
  expect(post?.counts).toEqual({ ...missing, likes: 7, comments: 0, views: 60 });
  expect(post?.history.map((point) => point.counts.views)).toEqual([40, 60, null]);

  await refresh("facebook");
  const youtube: Response = await app.request(`${base}/youtube/refresh`, { method: "POST", headers });
  expect(await youtube.json()).toEqual({ synced: 1 });
  const facebook: AnalyticsView = await load("facebook");
  expect(facebook.posts[0]?.publishedAt).toBe(Date.UTC(2024, 11, 9, 17, 16, 17));
  expect(facebook.posts[0]?.history[0]?.counts).toEqual({
    ...missing,
    likes: 5,
    reactions: 9,
    views: 0,
    comments: null,
  });
  expect((await load("youtube")).posts[0]?.history[0]?.counts).toEqual({
    ...missing,
    views: 7,
    likes: null,
    comments: null,
  });
  const details: AnalyticsView = await load("youtube?daily=1");
  expect(details.posts[0]?.daily?.map((row) => [row.date, row.counts.views, row.counts.shares])).toEqual([
    ["2025-01-01", 4, 1],
    ["2025-01-02", 3, 0],
  ]);
  expect(details.posts[0]?.counts.views).toBe(7);
  denyReport = true;
  const fallback: AnalyticsView = await load("youtube?daily=1");
  expect(fallback.historyError).toContain("Enable YouTube Analytics API");
  expect(fallback.posts[0]?.history[0]?.counts.views).toBe(7);
  expect(fallback.posts[0]?.daily).toEqual([]);
  expect(await load("tiktok")).toEqual({ posts: [], next: null });
  await refresh("tiktok");
  const tiktok: AnalyticsView = await load("tiktok");
  const batchUrl: string = base + "/refresh";
  expect((await app.request(batchUrl, { method: "POST" })).status).toBe(401);
  await repo.record("instagram", [cached], clock.now());
  await repo.record("tiktok", [cached], clock.now());
  likes = 11;
  denyReport = false;
  const batch: Response = await app.request(batchUrl + "?daily=1", { method: "POST", headers });
  expect(await batch.json()).toMatchObject({
    results: [
      { platform: "instagram", page: { posts: [{ counts: { likes: 11 } }] } },
      { platform: "facebook", page: { posts: [{ id: "fb-1" }] } },
      { platform: "youtube", page: { posts: [{ id: "video-1", daily: details.posts[0]?.daily }] } },
      { platform: "tiktok", page: { posts: [{ id: "tt-1" }] } },
    ],
  });
  expect((await load("instagram")).posts.map((item) => item.id)).toEqual(["ig-1"]);
  expect((await load("tiktok")).posts.map((item) => item.id)).toEqual(["tt-1"]);
  failYoutube = true;
  const partial: Response = await app.request(batchUrl, { method: "POST", headers });
  expect(await partial.json()).toMatchObject({
    results: [
      { platform: "instagram", page: expect.any(Object) },
      { platform: "facebook", page: expect.any(Object) },
      { platform: "youtube", error: "Could not reach YouTube. Try again shortly." },
      { platform: "tiktok", page: expect.any(Object) },
    ],
  });
  expect((await load("youtube")).posts[0]?.id).toBe("video-1");
  emptyInstagram = true;
  await refresh("instagram");
  expect(await load("instagram")).toEqual({ posts: [], next: null });
  emptyInstagram = false;
  await refresh("instagram");
  expect((await load("instagram")).posts[0]?.history[0]?.counts.likes).toBe(4);
  await runtime.database.run(
    "INSERT INTO social_posts (persona_id, platform, post_id, publication_id, first_seen_at, last_seen_at) VALUES ('owner', ?, ?, ?, ?, ?)",
    "instagram",
    "studio-post",
    "publication",
    clock.now(),
    clock.now(),
  );
  emptyInstagram = true;
  await refresh("instagram");
  expect((await load("instagram")).posts.map((item) => item.id)).toEqual(["studio-post"]);
  expect(tiktok.posts[0]?.publishedAt).toBe(1700000000000);
  expect(tiktok.posts[0]?.counts).toEqual({ ...missing, views: 10, likes: 2, comments: 0, shares: 1 });
});

it("handles missing and expired YouTube tokens without exposing provider responses", async () => {
  const missing: YoutubeClientImpl = new YoutubeClientImpl("");
  await expect(missing.check()).rejects.toThrow("Set the YouTube access token");
  const expired: YoutubeClientImpl = new YoutubeClientImpl(
    "expired",
    async () => new Response("private body", { status: 401 }),
  );
  await expect(expired.check()).rejects.toThrow(
    /^YouTube access token is invalid or expired\. Replace YOUTUBE_ACCESS_TOKEN\.$/,
  );
});

it("handles missing, expired, and unauthorized TikTok tokens without exposing provider responses", async () => {
  const missing: TiktokClientImpl = new TiktokClientImpl("");
  expect(await missing.configured()).toBe(false);
  await expect(missing.check()).rejects.toThrow("TikTok is not linked");
  const expired: TiktokClientImpl = new TiktokClientImpl(
    "expired",
    async () => new Response("private body", { status: 401 }),
  );
  await expect(expired.check()).rejects.toThrow(
    /^TikTok access token is invalid or expired\. Reconnect TikTok or replace the token in Settings\.$/,
  );
  const forbidden: TiktokClientImpl = new TiktokClientImpl("token", async () =>
    Response.json({ error: { code: "scope_not_authorized", message: "private detail" } }),
  );
  await expect(forbidden.check()).rejects.toThrow(
    /^TikTok permission missing\. Authorize user\.info\.basic and video\.list\.$/,
  );
});

it("checks Meta credentials with or without an Instagram user ID", async () => {
  await expect(new MetaClientImpl("", "").check()).rejects.toThrow("No token set");
  const withIg: MetaClientImpl = new MetaClientImpl("token", "ig-1", "v21.0", async (input) => {
    expect(String(input)).toContain("/ig-1?fields=username");
    return Response.json({ username: "celine" });
  });
  expect(await withIg.check()).toBe("Token works: Instagram @celine");
  const withoutIg: MetaClientImpl = new MetaClientImpl("token", "", "v21.0", async (input) => {
    expect(String(input)).toContain("/me?fields=name");
    return Response.json({ name: "Celine Studio" });
  });
  expect(await withoutIg.check()).toBe("Token works (Celine Studio), but the Instagram user ID is empty");
});

it("batches YouTube dates by video and drops rows before each publication", async () => {
  const youtube: YoutubeClientImpl = new YoutubeClientImpl("test", async (input) => {
    const query: URLSearchParams = new URL(String(input)).searchParams;
    expect(query.get("dimensions")).toBe("day,video");
    expect(query.get("filters")).toBe("video==first,second");
    return Response.json({
      columnHeaders: ["day", "video", "views"].map((name) => ({ name })),
      rows: [
        ["2025-05-01", "first", 4],
        ["2025-05-01", "second", 8],
        ["2025-05-03", "second", 0],
        ["2025-05-03", "other", 5],
      ],
    });
  });
  const client: YoutubeAnalyticsSource = new YoutubeAnalyticsSource(youtube);
  const shared: Omit<AnalyticsPost, "id" | "publishedAt"> = {
    title: "Sample",
    url: null,
    thumbnail: null,
    counts: {},
  };
  const daily: Awaited<ReturnType<typeof client.daily>> = await client.daily(
    [
      { ...shared, id: "first", publishedAt: Date.UTC(2025, 4, 1, 12) },
      { ...shared, id: "second", publishedAt: Date.UTC(2025, 4, 3, 12) },
    ],
    Date.UTC(2025, 4, 4, 12),
  );
  expect(daily.size).toBe(2);
  expect(daily.get("first")?.[0]?.counts.views).toBe(4);
  expect(daily.get("second")?.map((row) => row.counts.views)).toEqual([0]);
});
