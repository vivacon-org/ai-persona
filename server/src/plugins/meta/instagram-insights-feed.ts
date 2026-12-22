import type { MetaClient } from "./meta-client";
import type { InsightsFeed, MediaMetrics } from "@/modules/publishing";
import type { InsightsApiResponse } from "./model/insights-api-response";
import type { MediaListResponse } from "./model/media-list-response";
import type { MetaPayload } from "./model/meta-payload";

/** Insights of her own Instagram posts. */
export class InstagramInsightsFeed implements InsightsFeed {
  readonly platform: string = "instagram";
  readonly name: string = "Instagram";

  constructor(private metaClient: MetaClient) {}

  async ready(): Promise<boolean> {
    return this.metaClient.configured;
  }

  async metrics(mediaId: string): Promise<MediaMetrics> {
    const out: MediaMetrics = { reach: null, likes: null, comments: null, saved: null, shares: null, views: null };
    const mediaInfo: MetaPayload = await this.metaClient.get(mediaId, { fields: "like_count,comments_count" });
    out.likes = mediaInfo.like_count ?? null;
    out.comments = mediaInfo.comments_count ?? null;
    for (const metric of ["reach,saved,shares,views", "reach,saved"]) {
      try {
        const response: InsightsApiResponse = await this.metaClient.get<InsightsApiResponse>(`${mediaId}/insights`, {
          metric,
        });
        for (const entry of response.data ?? []) {
          const value: number | undefined = entry.values?.[0]?.value ?? entry.total_value?.value;
          const key: keyof MediaMetrics = entry.name as keyof MediaMetrics;
          if (typeof value === "number" && key in out) out[key] = value;
        }
        break;
      } catch {
        /* try the smaller set */
      }
    }
    return out;
  }

  async findMediaId(permalink: string): Promise<string | null> {
    const normalizeUrl: (url: string) => string = (url: string) =>
      (url.split("?")[0] ?? url).replace(/\/$/, "").replace(/^https?:\/\/(www\.)?/, "");
    const response: MediaListResponse = await this.metaClient.get<MediaListResponse>(
      `${this.metaClient.igUserId}/media`,
      {
        fields: "id,permalink",
        limit: "50",
      },
    );
    return (
      (response.data ?? []).find((item) => item.permalink && normalizeUrl(item.permalink) === normalizeUrl(permalink))
        ?.id ?? null
    );
  }
}
