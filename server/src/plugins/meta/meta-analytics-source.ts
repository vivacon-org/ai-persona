import { type AnalyticsPage, type AnalyticsPost, type AnalyticsSource, parseCounts } from "@/modules/publishing";
import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import { httpsUrlOf, objectsOf, textOf, timeOf } from "@/modules/shared/domain/util/json-read";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import { MetaError } from "./meta-error";
import type { MetaClient } from "./meta-client";

const PAGE_SIZE: string = "20";
// Facebook reserves "likes" as a native field, so the filtered edge needs a distinct alias.
const LIKE_REACTIONS: string = "like_reactions";

/** Posts and numbers of the Instagram account, or of the Facebook Page. */
export class MetaAnalyticsSource implements AnalyticsSource {
  readonly name: string;
  private instagram: boolean;

  constructor(
    readonly platform: "instagram" | "facebook",
    private metaClient: MetaClient,
    private pageId: string,
  ) {
    this.instagram = platform === "instagram";
    this.name = this.instagram ? "Instagram" : "Facebook";
  }

  async ready(): Promise<boolean> {
    return this.metaClient.configured && (this.instagram || this.pageId !== "");
  }

  async page(cursor: string | undefined): Promise<AnalyticsPage> {
    const params: Record<string, string> = { limit: PAGE_SIZE, ...(cursor ? { after: cursor } : {}) };
    const { instagram } = this;
    const metrics: string[] = instagram ? ["views,reach,saved,shares", "views"] : ["post_media_view"];
    const fields: string = instagram
      ? "id,caption,timestamp,permalink,media_type,media_url,thumbnail_url,like_count,comments_count"
      : `id,message,story,created_time,permalink_url,full_picture,reactions.type(LIKE).limit(0).summary(true).as(${LIKE_REACTIONS}),reactions.limit(0).summary(true),comments.limit(0).summary(true),shares`;
    let path: string = `${encodeURIComponent(this.metaClient.igUserId)}/media`;
    let token: string | undefined;
    if (!instagram) {
      if (!this.pageId) throw new MetaError("Configure the Facebook Page in Settings to load posts.");
      const pageId: string = encodeURIComponent(this.pageId);
      const { access_token }: { access_token?: string } = await this.metaClient.get(pageId, { fields: "access_token" });
      if (!access_token) throw new MetaError("Meta did not return a Facebook Page access token.");
      path = `${pageId}/published_posts`;
      token = access_token;
    }

    // Keep the base feed available when only a subset of insights is supported.
    const result: JsonObject = await this.metaFeed(path, params, fields, metrics, token);

    const posts: AnalyticsPost[] = [];
    for (const item of objectsOf(result.data)) {
      const id: string | null = textOf(item.id);
      if (!id) continue;
      const summary: (key: string) => JsonValue | undefined = (key) =>
        asJsonObject(asJsonObject(item[key]).summary).total_count;
      const insights: JsonObject[] = objectsOf(asJsonObject(item.insights).data);
      const insight: (name: string) => JsonValue | undefined = (name) => {
        const entry: JsonObject | undefined = insights.find((value) => value.name === name);
        return objectsOf(entry?.values)[0]?.value ?? asJsonObject(entry?.total_value).value;
      };
      posts.push({
        id,
        title: (instagram ? textOf(item.caption) : (textOf(item.message) ?? textOf(item.story))) ?? "",
        publishedAt: timeOf(instagram ? item.timestamp : item.created_time),
        url: httpsUrlOf(instagram ? item.permalink : item.permalink_url),
        thumbnail: httpsUrlOf(
          instagram ? (item.thumbnail_url ?? (item.media_type !== "VIDEO" ? item.media_url : null)) : item.full_picture,
        ),
        counts: instagram
          ? parseCounts({
              views: insight("views"),
              likes: item.like_count,
              comments: item.comments_count,
              shares: insight("shares"),
              saved: insight("saved"),
              reach: insight("reach"),
            })
          : parseCounts({
              views: insight("post_media_view"),
              likes: summary(LIKE_REACTIONS),
              reactions: summary("reactions"),
              comments: summary("comments"),
              shares: asJsonObject(item.shares).count,
            }),
      });
    }
    const paging: JsonObject = asJsonObject(result.paging);
    return { posts, next: paging.next ? textOf(asJsonObject(paging.cursors).after) : null };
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
}
