import { completeCounts, type DailyActivity } from "@/modules/publishing/domain/valueobject/analytics-post";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { YoutubeClient } from "@/modules/shared/infra/client/model/youtube-client";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import { TIKTOK_VIDEOS_URL, YOUTUBE_WATCH_URL } from "@/modules/shared/infra/client/social-urls";
import { MetaError } from "@/modules/shared/infra/client/meta-error";
import type { MetaClient } from "@/modules/shared/infra/client/model/meta-client";
import type {
  AnalyticsCounts,
  AnalyticsMetric,
  AnalyticsPage,
  AnalyticsPlatform,
  AnalyticsPost,
} from "@/modules/publishing/domain/valueobject/analytics-post";

const PAGE_SIZE: string = "20";
// Facebook reserves "likes" as a native field, so the filtered edge needs a distinct alias.
const LIKE_REACTIONS: string = "like_reactions";

export class AnalyticsClient {
  constructor(
    private metaClient: MetaClient,
    private pageId: string,
    private youtubeClient: YoutubeClient,
    private tiktokAccess: () => Promise<string | null> = async () => null,
    private http: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  async page(platform: AnalyticsPlatform, cursor: string | undefined): Promise<AnalyticsPage> {
    if (platform === "tiktok") return this.tiktok(cursor);
    return platform === "youtube" ? this.youtube(cursor) : this.meta(platform, cursor);
  }

  private async meta(platform: "instagram" | "facebook", cursor: string | undefined): Promise<AnalyticsPage> {
    const params: Record<string, string> = { limit: PAGE_SIZE, ...(cursor ? { after: cursor } : {}) };
    const instagram: boolean = platform === "instagram";
    const metrics: string[] = instagram ? ["views,reach,saved,shares", "views"] : ["post_media_view"];
    const fields: string = instagram
      ? "id,caption,timestamp,permalink,media_type,media_url,thumbnail_url,like_count,comments_count"
      : `id,message,story,created_time,permalink_url,full_picture,reactions.type(LIKE).limit(0).summary(true).as(${LIKE_REACTIONS}),reactions.limit(0).summary(true),comments.limit(0).summary(true),shares`;
    let path: string = `${encodeURIComponent(this.metaClient.igUserId)}/media`;
    let token: string | undefined;
    if (!instagram) {
      if (!this.pageId) throw new DomainError("Configure the Facebook Page in Settings to load posts.", "unavailable");
      const pageId: string = encodeURIComponent(this.pageId);
      const { access_token }: { access_token?: string } = await this.metaClient.get(pageId, { fields: "access_token" });
      if (!access_token) throw new MetaError("Meta did not return a Facebook Page access token.");
      path = `${pageId}/published_posts`;
      token = access_token;
    }

    // Keep the base feed available when only a subset of insights is supported.
    const result: JsonObject = await this.metaFeed(path, params, fields, metrics, token);

    const posts: AnalyticsPost[] = [];
    for (const item of items(result.data)) {
      const id: string | null = string(item.id);
      if (!id) continue;
      const summary: (key: string) => JsonValue | undefined = (key) => object(object(item[key]).summary).total_count;
      const insights: JsonObject[] = items(object(item.insights).data);
      const insight: (name: string) => JsonValue | undefined = (name) => {
        const entry: JsonObject | undefined = insights.find((value) => value.name === name);
        return items(entry?.values)[0]?.value ?? object(entry?.total_value).value;
      };
      posts.push({
        id,
        title: (instagram ? string(item.caption) : (string(item.message) ?? string(item.story))) ?? "",
        publishedAt: timestamp(instagram ? item.timestamp : item.created_time),
        url: httpsUrl(instagram ? item.permalink : item.permalink_url),
        thumbnail: httpsUrl(
          instagram ? (item.thumbnail_url ?? (item.media_type !== "VIDEO" ? item.media_url : null)) : item.full_picture,
        ),
        counts: instagram
          ? counts({
              views: insight("views"),
              likes: item.like_count,
              comments: item.comments_count,
              shares: insight("shares"),
              saved: insight("saved"),
              reach: insight("reach"),
            })
          : counts({
              views: insight("post_media_view"),
              likes: summary(LIKE_REACTIONS),
              reactions: summary("reactions"),
              comments: summary("comments"),
              shares: object(item.shares).count,
            }),
      });
    }
    const paging: JsonObject = object(result.paging);
    return { posts, next: paging.next ? string(object(paging.cursors).after) : null };
  }

  private async metaFeed(
    path: string,
    params: Record<string, string>,
    fields: string,
    metrics: string[],
    token?: string,
  ): Promise<JsonObject> {
    for (const metric of metrics) {
      try {
        return await this.metaClient.get(
          path,
          { ...params, fields: fields + ",insights.metric(" + metric + ")" },
          token,
        );
      } catch (error) {
        if (!(error instanceof MetaError) || this.metaClient.pausedUntil) throw error;
      }
    }
    return this.metaClient.get(path, { ...params, fields }, token);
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
    const columns: string[] = items(report.columnHeaders).map((column) => string(column.name) ?? "");
    for (const row of Array.isArray(report.rows) ? report.rows : []) {
      if (!Array.isArray(row)) continue;
      const value: (key: string) => JsonValue | undefined = (key) => row[columns.indexOf(key)];
      const id: string | null | undefined = ids.length === 1 ? ids[0] : string(value("video"));
      const date: string | null = string(value("day"));
      if (!id || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const start: string | undefined = starts.get(id);
      if (!start || date < start || date > endDate) continue;
      const rows: DailyActivity[] = result.get(id) ?? [];
      rows.push({
        date,
        counts: completeCounts(
          counts({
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

  private async tiktok(cursor: string | undefined): Promise<AnalyticsPage> {
    const token: string | null = await this.tiktokAccess();
    if (!token) return { posts: [], next: null };
    const fields: string =
      "id,title,video_description,create_time,share_url,cover_image_url,view_count,like_count,comment_count,share_count";
    const response: Response = await this.http(TIKTOK_VIDEOS_URL + "?fields=" + fields, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ max_count: Number(PAGE_SIZE), ...(cursor ? { cursor: Number(cursor) } : {}) }),
    });
    const payload: JsonObject = object(await response.json().catch(() => null));
    const data: JsonObject = object(payload.data);
    if (!response.ok || object(payload.error).code !== "ok" || !Array.isArray(data.videos))
      throw new DomainError(
        "Could not read TikTok videos. Check the video.list permission in Settings.",
        "unavailable",
      );
    const posts: AnalyticsPost[] = [];
    for (const video of items(data.videos)) {
      const id: string | null = string(video.id);
      if (!id) continue;
      posts.push({
        id,
        title: string(video.title) ?? string(video.video_description) ?? "",
        publishedAt:
          typeof video.create_time === "number" &&
          Number.isSafeInteger(video.create_time) &&
          video.create_time > 0 &&
          video.create_time < 8640000000000
            ? video.create_time * 1000
            : null,
        url: httpsUrl(video.share_url),
        thumbnail: httpsUrl(video.cover_image_url),
        counts: counts({
          views: video.view_count,
          likes: video.like_count,
          comments: video.comment_count,
          shares: video.share_count,
        }),
      });
    }
    return { posts, next: data.has_more && typeof data.cursor === "number" ? String(data.cursor) : null };
  }

  private async youtube(cursor: string | undefined): Promise<AnalyticsPage> {
    const { uploads }: { uploads: string } = await this.youtubeClient.channel();
    const page: JsonObject = await this.youtubeClient.get("playlistItems", {
      part: "contentDetails",
      playlistId: uploads,
      maxResults: PAGE_SIZE,
      ...(cursor ? { pageToken: cursor } : {}),
    });
    const ids: string[] = items(page.items)
      .map((item) => string(object(item.contentDetails).videoId))
      .filter((id): id is string => id !== null);
    const next: string | null = string(page.nextPageToken);
    if (!ids.length) return { posts: [], next };
    const videos: JsonObject = await this.youtubeClient.get("videos", {
      part: "snippet,statistics",
      id: ids.join(","),
    });
    const posts: AnalyticsPost[] = [];
    for (const video of items(videos.items)) {
      const id: string | null = string(video.id);
      if (!id) continue;
      const snippet: JsonObject = object(video.snippet);
      const thumbnails: JsonObject = object(snippet.thumbnails);
      const stats: JsonObject = object(video.statistics);
      posts.push({
        id,
        title: string(snippet.title) ?? "",
        publishedAt: timestamp(snippet.publishedAt),
        url: `${YOUTUBE_WATCH_URL}${encodeURIComponent(id)}`,
        thumbnail: httpsUrl(object(thumbnails.medium ?? thumbnails.default).url),
        counts: counts({ views: stats.viewCount, likes: stats.likeCount, comments: stats.commentCount }),
      });
    }
    return { posts, next };
  }
}

function object<Value>(value: Value): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : {};
}

function items(value: JsonValue | undefined): JsonObject[] {
  return Array.isArray(value) ? value.map(object) : [];
}

function string(value: JsonValue | undefined): string | null {
  return typeof value === "string" && value ? value : null;
}

function timestamp(value: JsonValue | undefined): number | null {
  const time: number = Date.parse(string(value) ?? "");
  return Number.isFinite(time) ? time : null;
}

function httpsUrl(value: JsonValue | undefined): string | null {
  const url: URL | null = URL.parse(string(value) ?? "");
  return url?.protocol === "https:" && !url.username && !url.password ? url.href : null;
}

function counts(values: Partial<Record<AnalyticsMetric, JsonValue | undefined>>): AnalyticsCounts {
  const result: AnalyticsCounts = {};
  for (const [key, value] of Object.entries(values)) {
    const count: number =
      typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value)) ? Number(value) : Number.NaN;
    if (Number.isSafeInteger(count) && count >= 0) result[key as AnalyticsMetric] = count;
  }
  return result;
}
