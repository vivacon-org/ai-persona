import type { MetaGraph } from "../../../shared/infra/client/meta-graph";
import type { InsightsFeed } from "../../domain/port/insights-feed";
import type { MediaMetrics } from "../../domain/valueobject/media-metrics";
import type { InsightsApiResponse } from "./model/insights-api-response";
import type { MediaListResponse } from "./model/media-list-response";

/** Insights of her own Instagram posts. */
export class MetaInsights implements InsightsFeed {
  constructor(private meta: MetaGraph) {}

  async metrics(mediaId: string): Promise<MediaMetrics> {
    const out: MediaMetrics = { reach: null, likes: null, comments: null, saved: null, shares: null, views: null };
    const m = await this.meta.get(mediaId, { fields: "like_count,comments_count" });
    out.likes = m.like_count ?? null;
    out.comments = m.comments_count ?? null;
    for (const metric of ["reach,saved,shares,views", "reach,saved"]) {
      try {
        const r = await this.meta.get<InsightsApiResponse>(`${mediaId}/insights`, { metric });
        for (const d of r.data ?? []) {
          const v = d.values?.[0]?.value ?? d.total_value?.value;
          const key = d.name as keyof MediaMetrics;
          if (typeof v === "number" && key in out) out[key] = v;
        }
        break;
      } catch {
        /* try the smaller set */
      }
    }
    return out;
  }

  async findMediaId(permalink: string): Promise<string | null> {
    const key = (u: string) => (u.split("?")[0] ?? u).replace(/\/$/, "").replace(/^https?:\/\/(www\.)?/, "");
    const r = await this.meta.get<MediaListResponse>(`${this.meta.igUserId}/media`, { fields: "id,permalink", limit: "50" });
    return (r.data ?? []).find((x) => x.permalink && key(x.permalink) === key(permalink))?.id ?? null;
  }
}
