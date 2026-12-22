import { type AnalyticsPage, type AnalyticsPost, type AnalyticsSource, parseCounts } from "@/modules/publishing";
import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import { httpsUrlOf, objectsOf, textOf } from "@/modules/shared/domain/util/json-read";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { TiktokClient } from "./tiktok-client";
import type { TiktokPayload } from "./model/tiktok-payload";
import { TiktokError } from "./tiktok-error";

const PAGE_SIZE: number = 20;

/** The user's own TikTok videos and their counts. */
export class TiktokAnalyticsSource implements AnalyticsSource {
  readonly platform: string = "tiktok";
  readonly name: string = "TikTok";

  constructor(private tiktokClient: TiktokClient) {}

  ready(): Promise<boolean> {
    return this.tiktokClient.configured();
  }

  async page(cursor: string | undefined): Promise<AnalyticsPage> {
    const fields: string =
      "id,title,video_description,create_time,share_url,cover_image_url,view_count,like_count,comment_count,share_count";
    const payload: TiktokPayload = await this.tiktokClient.listVideos(fields, PAGE_SIZE, cursor);
    const data: JsonObject = asJsonObject(payload.data);
    if (!Array.isArray(data.videos))
      throw new TiktokError("Could not read TikTok videos. Check the video.list permission in Settings.");
    const posts: AnalyticsPost[] = [];
    for (const video of objectsOf(data.videos)) {
      const id: string | null = textOf(video.id);
      if (!id) continue;
      posts.push({
        id,
        title: textOf(video.title) ?? textOf(video.video_description) ?? "",
        publishedAt:
          typeof video.create_time === "number" &&
          Number.isSafeInteger(video.create_time) &&
          video.create_time > 0 &&
          video.create_time < 8640000000000
            ? video.create_time * 1000
            : null,
        url: httpsUrlOf(video.share_url),
        thumbnail: httpsUrlOf(video.cover_image_url),
        counts: parseCounts({
          views: video.view_count,
          likes: video.like_count,
          comments: video.comment_count,
          shares: video.share_count,
        }),
      });
    }
    return { posts, next: data.has_more && typeof data.cursor === "number" ? String(data.cursor) : null };
  }
}
