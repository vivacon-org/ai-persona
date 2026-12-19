import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { makeApp } from "../../src/app/app";
import { buildContainer, type Container } from "../../src/app/build";
import { localRuntime } from "../../src/app/container";
import type { Runtime } from "../../src/app/runtime";
import { AnalyticsClient, AnalyticsService, AnalyticsRepo } from "../../src/modules/publishing";
import type { AnalyticsView } from "../../src/modules/publishing/domain/valueobject/analytics-post";
import type { Config } from "../../src/modules/shared/domain/valueobject/config";
import { MetaClientImpl } from "../../src/modules/shared/infra/client/meta-client-impl";
import { FakeClock, HOUR, readJson, testConfig } from "../support/helpers";

it("lists connected platform posts, preserves chart readings, and leaves TikTok empty", async () => {
  const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-dashboard-")));
  const runtime: Runtime = await localRuntime(config, ":memory:");
  const container: Container = buildContainer(config, runtime);
  const clock: FakeClock = new FakeClock();
  let likes: number = 3;
  const metaClient: MetaClientImpl = new MetaClientImpl(
    "meta-test-token",
    "ig-account",
    "v21.0",
    async (input, init) => {
      const url: URL = new URL(String(input));
      if (url.pathname.endsWith("/ig-account/media")) {
        const older: boolean = url.searchParams.get("after") === "older";
        return Response.json({
          data: [{ id: older ? "ig-older" : "ig-1", caption: "Instagram post", like_count: likes, comments_count: 0 }],
          ...(older ? {} : { paging: { next: "private-url", cursors: { after: "older" } } }),
        });
      }
      if (url.pathname.endsWith("/fb-page")) return Response.json({ access_token: "page-test-token" });
      expect(url.pathname).toMatch(/\/fb-page\/published_posts$/);
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer page-test-token");
      return Response.json({
        data: [{ id: "fb-1", message: "Facebook post", reactions: { summary: { total_count: 9 } } }],
      });
    },
  );
  const analyticsClient: AnalyticsClient = new AnalyticsClient(
    metaClient,
    "fb-page",
    async () => ({ channelId: "channel", accessToken: "youtube-test-token" }),
    async (input, init) => {
      const url: URL = new URL(String(input));
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer youtube-test-token");
      if (url.pathname.endsWith("/channels")) {
        expect(url.searchParams.get("id")).toBe("channel");
        return Response.json({ items: [{ contentDetails: { relatedPlaylists: { uploads: "uploads" } } }] });
      }
      if (url.pathname.endsWith("/playlistItems")) {
        expect(url.searchParams.get("playlistId")).toBe("uploads");
        return Response.json({ items: [{ contentDetails: { videoId: "video-1" } }] });
      }
      expect(url.searchParams.get("id")).toBe("video-1");
      return Response.json({
        items: [{ id: "video-1", snippet: { title: "YouTube video" }, statistics: { viewCount: "7" } }],
      });
    },
  );
  container.analyticsService = new AnalyticsService(analyticsClient, new AnalyticsRepo(runtime.database), clock, 90);
  await container.authService.setAccount("owner@example.com", "correct horse");
  const app: ReturnType<typeof makeApp> = makeApp(container);
  const base: string = "/api/analytics";
  expect((await app.request(`${base}/instagram`)).status).toBe(401);
  const headers: Record<string, string> = {
    cookie: "aip_session=" + (await container.authService.login("owner@example.com", "correct horse")),
  };
  const load: (path: string) => Promise<AnalyticsView> = async (path) =>
    readJson(await app.request(`${base}/${path}`, { headers }));
  const refresh: (platform: string) => Promise<{ synced: number }> = async (platform) =>
    readJson(await app.request(`${base}/${platform}/refresh`, { method: "POST", headers }));

  // DB-only read before first sync returns empty (no live platform call)
  expect(await load("instagram")).toEqual({ posts: [], next: null });

  await refresh("instagram");
  const first: AnalyticsView = await load("instagram");
  expect(first.posts[0]?.history).toEqual([{ at: clock.now(), counts: { likes: 3, comments: 0 } }]);

  // Changing upstream likes does NOT affect DB-only GET until refresh is called
  likes = 4;
  clock.advance(1_000);
  expect((await load("instagram")).posts[0]?.history[0]?.counts.likes).toBe(3);

  await refresh("instagram");
  expect((await load("instagram")).posts[0]?.history).toEqual([{ at: clock.now(), counts: { likes: 4, comments: 0 } }]);
  likes = 6;
  clock.advance(HOUR);
  await refresh("instagram");
  expect((await load("instagram")).posts[0]?.history.map((point) => point.counts.likes)).toEqual([4, 6]);

  await refresh("facebook");
  await refresh("youtube");
  expect((await load("facebook")).posts[0]?.history[0]?.counts).toEqual({ reactions: 9 });
  expect((await load("youtube")).posts[0]?.history[0]?.counts).toEqual({ views: 7 });
  expect(await load("tiktok")).toEqual({ posts: [], next: null });
});
