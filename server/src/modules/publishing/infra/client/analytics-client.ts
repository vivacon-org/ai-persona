import { DomainError } from "../../../shared/domain/valueobject/domain-error";
import type { JsonObject, JsonValue } from "../../../shared/domain/valueobject/json-value";
import { MetaError } from "../../../shared/infra/client/meta-error";
import type { MetaClient } from "../../../shared/infra/client/model/meta-client";
import type {
  AnalyticsCounts,
  AnalyticsMetric,
  AnalyticsPage,
  AnalyticsPlatform,
  AnalyticsPost,
} from "../../domain/valueobject/analytics-post";

const PAGE_SIZE: string = "20";

export class AnalyticsClient {
  constructor(
    private metaClient: MetaClient,
    private pageId: string,
    private youtubeAccess: () => Promise<{ channelId: string; accessToken: string }>,
    private fetcher: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  async page(platform: AnalyticsPlatform, cursor: string | undefined): Promise<AnalyticsPage> {
    return platform === "youtube" ? this.youtube(cursor) : this.meta(platform, cursor);
  }

  private async meta(platform: "instagram" | "facebook", cursor: string | undefined): Promise<AnalyticsPage> {
    const params: Record<string, string> = { limit: PAGE_SIZE, ...(cursor ? { after: cursor } : {}) };
    let result: JsonObject;
    const instagram: boolean = platform === "instagram";
    if (instagram) {
      result = await this.metaClient.get(`${encodeURIComponent(this.metaClient.igUserId)}/media`, {
        ...params,
        fields: "id,caption,timestamp,permalink,media_type,media_url,thumbnail_url,like_count,comments_count",
      });
    } else {
      if (!this.pageId) throw new DomainError("Configure the Facebook Page in Settings to load posts.", "unavailable");
      const pageId: string = encodeURIComponent(this.pageId);
      const { access_token }: { access_token?: string } = await this.metaClient.get(pageId, { fields: "access_token" });
      if (!access_token) throw new MetaError("Meta did not return a Facebook Page access token.");
      result = await this.metaClient.get(
        `${pageId}/published_posts`,
        {
          ...params,
          fields:
            "id,message,story,created_time,permalink_url,full_picture,reactions.limit(0).summary(true),comments.limit(0).summary(true),shares",
        },
        access_token,
      );
    }

    const posts: AnalyticsPost[] = [];
    for (const item of items(result.data)) {
      const id: string | null = string(item.id);
      if (!id) continue;
      const summary: (key: string) => JsonValue | undefined = (key) => object(object(item[key]).summary).total_count;
      posts.push({
        id,
        title: (instagram ? string(item.caption) : (string(item.message) ?? string(item.story))) ?? "",
        publishedAt: timestamp(instagram ? item.timestamp : item.created_time),
        url: httpsUrl(instagram ? item.permalink : item.permalink_url),
        thumbnail: httpsUrl(
          instagram ? (item.thumbnail_url ?? (item.media_type !== "VIDEO" ? item.media_url : null)) : item.full_picture,
        ),
        counts: instagram
          ? counts({ likes: item.like_count, comments: item.comments_count })
          : counts({
              reactions: summary("reactions"),
              comments: summary("comments"),
              shares: object(item.shares).count,
            }),
      });
    }
    const paging: JsonObject = object(result.paging);
    return { posts, next: paging.next ? string(object(paging.cursors).after) : null };
  }

  private async youtube(cursor: string | undefined): Promise<AnalyticsPage> {
    const { channelId, accessToken }: { channelId: string; accessToken: string } = await this.youtubeAccess();
    const channel: JsonObject = await this.google("channels", { part: "contentDetails", id: channelId }, accessToken);
    const uploads: string | null = string(
      object(object(items(channel.items)[0]?.contentDetails).relatedPlaylists).uploads,
    );
    if (!uploads) throw new DomainError("YouTube did not return the channel's uploads playlist.", "unavailable");
    const page: JsonObject = await this.google(
      "playlistItems",
      {
        part: "contentDetails",
        playlistId: uploads,
        maxResults: PAGE_SIZE,
        ...(cursor ? { pageToken: cursor } : {}),
      },
      accessToken,
    );
    const ids: string[] = items(page.items)
      .map((item) => string(object(item.contentDetails).videoId))
      .filter((id): id is string => id !== null);
    const next: string | null = string(page.nextPageToken);
    if (!ids.length) return { posts: [], next };
    const videos: JsonObject = await this.google(
      "videos",
      { part: "snippet,statistics", id: ids.join(",") },
      accessToken,
    );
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
        url: `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`,
        thumbnail: httpsUrl(object(thumbnails.medium ?? thumbnails.default).url),
        counts: counts({ views: stats.viewCount, likes: stats.likeCount, comments: stats.commentCount }),
      });
    }
    return { posts, next };
  }

  private async google(resource: string, params: Record<string, string>, accessToken: string): Promise<JsonObject> {
    const url: string = `https://www.googleapis.com/youtube/v3/${resource}?${new URLSearchParams(params)}`;
    let response: Response;
    try {
      response = await this.fetcher(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new DomainError("Could not reach YouTube. Try again shortly.", "unavailable");
    }
    if (!response.ok)
      throw new DomainError(`YouTube could not load channel uploads (HTTP ${response.status}).`, "unavailable");
    return object(await response.json());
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
