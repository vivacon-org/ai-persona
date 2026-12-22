import {
  type AnalyticsPage,
  type AnalyticsPost,
  type AnalyticsSource,
  completeCounts,
  type DailyActivity,
  parseCounts,
} from "@/modules/publishing";
import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import { httpsUrlOf, objectsOf, textOf, timeOf } from "@/modules/shared/domain/util/json-read";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import type { YoutubeClient } from "./youtube-client";
import { YOUTUBE_WATCH_URL } from "./youtube-urls";

const PAGE_SIZE: string = "20";

/** The channel's uploads with their statistics, and views per day. */
export class YoutubeAnalyticsSource implements AnalyticsSource {
  readonly platform: string = "youtube";
  readonly name: string = "YouTube";

  constructor(private youtubeClient: YoutubeClient) {}

  ready(): Promise<boolean> {
    return this.youtubeClient.ready();
  }

  async page(cursor: string | undefined): Promise<AnalyticsPage> {
    const { uploads }: { uploads: string } = await this.youtubeClient.channel();
    const page: JsonObject = await this.youtubeClient.get("playlistItems", {
      part: "contentDetails",
      playlistId: uploads,
      maxResults: PAGE_SIZE,
      ...(cursor ? { pageToken: cursor } : {}),
    });
    const ids: string[] = objectsOf(page.items)
      .map((item) => textOf(asJsonObject(item.contentDetails).videoId))
      .filter((id): id is string => id !== null);
    const next: string | null = textOf(page.nextPageToken);
    if (!ids.length) return { posts: [], next };
    const videos: JsonObject = await this.youtubeClient.get("videos", {
      part: "snippet,statistics",
      id: ids.join(","),
    });
    const posts: AnalyticsPost[] = [];
    for (const video of objectsOf(videos.items)) {
      const id: string | null = textOf(video.id);
      if (!id) continue;
      const snippet: JsonObject = asJsonObject(video.snippet);
      const thumbnails: JsonObject = asJsonObject(snippet.thumbnails);
      const stats: JsonObject = asJsonObject(video.statistics);
      posts.push({
        id,
        title: textOf(snippet.title) ?? "",
        publishedAt: timeOf(snippet.publishedAt),
        url: `${YOUTUBE_WATCH_URL}${encodeURIComponent(id)}`,
        thumbnail: httpsUrlOf(asJsonObject(thumbnails.medium ?? thumbnails.default).url),
        counts: parseCounts({ views: stats.viewCount, likes: stats.likeCount, comments: stats.commentCount }),
      });
    }
    return { posts, next };
  }

  async daily(posts: AnalyticsPost[], now: number): Promise<Map<string, DailyActivity[]>> {
    const result: Map<string, DailyActivity[]> = new Map();
    const dates: Intl.DateTimeFormat = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const starts: Map<string, string> = new Map();
    for (const post of posts) {
      if (post.publishedAt !== null && post.publishedAt <= now && /^[A-Za-z0-9_-]+$/.test(post.id))
        starts.set(post.id, dates.format(post.publishedAt));
    }
    const startDate: string | undefined = [...starts.values()].sort()[0];
    if (!startDate) return result;
    const endDate: string = dates.format(now);
    const ids: string[] = [...starts.keys()];
    const report: JsonObject = await this.youtubeClient.report({
      ids: "channel==MINE",
      startDate,
      endDate,
      filters: "video==" + ids.join(","),
      dimensions: ids.length === 1 ? "day" : "day,video",
      metrics: "views,likes,comments,shares",
      sort: "day",
    });
    const columns: string[] = objectsOf(report.columnHeaders).map((column) => textOf(column.name) ?? "");
    for (const row of Array.isArray(report.rows) ? report.rows : []) {
      if (!Array.isArray(row)) continue;
      const value: (key: string) => JsonValue | undefined = (key) => row[columns.indexOf(key)];
      const id: string | null | undefined = ids.length === 1 ? ids[0] : textOf(value("video"));
      const date: string | null = textOf(value("day"));
      if (!id || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const start: string | undefined = starts.get(id);
      if (!start || date < start || date > endDate) continue;
      const rows: DailyActivity[] = result.get(id) ?? [];
      rows.push({
        date,
        counts: completeCounts(
          parseCounts({
            views: value("views"),
            likes: value("likes"),
            comments: value("comments"),
            shares: value("shares"),
          }),
        ),
      });
      result.set(id, rows);
    }
    return result;
  }
}
