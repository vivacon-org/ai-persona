import type { MediaItem } from "@/modules/shared/domain/valueobject/media-item";
import { MetaError } from "@/modules/shared/infra/client/meta-error";
import type { MetaClient } from "@/modules/shared/infra/client/model/meta-client";
import type { HashtagCache } from "@/modules/trends/domain/port/hashtag-cache";
import type { TrendFeed } from "@/modules/trends/domain/port/trend-feed";
import type { AccountProfile } from "@/modules/trends/domain/valueobject/account-profile";
import type { FeedPage } from "@/modules/trends/domain/valueobject/feed-page";
import type { FetchedPost } from "@/modules/trends/domain/valueobject/fetched-post";
import type { PagedRawPosts } from "./model/paged-raw-posts";
import type { RawMediaItem } from "./model/raw-media-item";
import type { RawPost } from "./model/raw-post";

const WEEK: number = 7 * 86_400_000;
const POST_FIELDS: "id,caption,like_count,comments_count,media_type,media_product_type,timestamp,permalink,media_url,thumbnail_url" =
  "id,caption,like_count,comments_count,media_type,media_product_type,timestamp,permalink,media_url,thumbnail_url";
const CHILDREN: "children{media_type,media_url,thumbnail_url}" = "children{media_type,media_url,thumbnail_url}";
const HASHTAG_FIELDS: "id,caption,like_count,comments_count,media_type,timestamp,permalink,media_url" =
  "id,caption,like_count,comments_count,media_type,timestamp,permalink,media_url";

export function parsePost(rawPost: RawPost, username: string | null): FetchedPost {
  const toMediaItem: (item: RawMediaItem) => MediaItem = (item: RawMediaItem): MediaItem => ({
    type: item.media_type === "VIDEO" ? "VIDEO" : "IMAGE",
    url: item.media_url ?? null,
    thumbnailUrl: item.thumbnail_url ?? null,
  });
  const children: RawMediaItem[] = rawPost.children?.data ?? [];
  const media: MediaItem[] =
    rawPost.media_type === "CAROUSEL_ALBUM" && children.length ? children.map(toMediaItem) : [toMediaItem(rawPost)];
  return {
    id: String(rawPost.id),
    username: rawPost.username ?? username,
    permalink: rawPost.permalink ?? "",
    mediaType: rawPost.media_type === "VIDEO" || rawPost.media_type === "CAROUSEL_ALBUM" ? rawPost.media_type : "IMAGE",
    productType: rawPost.media_product_type ?? null,
    caption: rawPost.caption ?? "",
    postedAt: Date.parse(String(rawPost.timestamp ?? "").replace(/\+0000$/, "Z")) || Date.now(),
    media: media.filter((item) => item.url || item.thumbnailUrl),
    likes: typeof rawPost.like_count === "number" ? rawPost.like_count : null,
    comments: typeof rawPost.comments_count === "number" ? rawPost.comments_count : 0,
  };
}

const nextCursor: (list: PagedRawPosts | undefined) => string | null = (
  list: PagedRawPosts | undefined,
): string | null => (list?.paging?.next && list.paging.cursors?.after) || null;

export class MetaTrendFeed implements TrendFeed {
  constructor(
    private metaClient: MetaClient,
    private hashtagCache: HashtagCache,
    private now: () => number = Date.now,
  ) {}

  async account(username: string, limit: number, after: string | null = null): Promise<AccountProfile> {
    const page: string = after ? `.after(${after})` : "";
    const fields: string = `business_discovery.username(${username}){username,followers_count,media.limit(${limit})${page}{${POST_FIELDS},${CHILDREN}}}`;
    const json: { business_discovery?: { username?: string; followers_count?: number; media?: PagedRawPosts } } =
      await this.metaClient.get<{
        business_discovery?: { username?: string; followers_count?: number; media?: PagedRawPosts };
      }>(this.metaClient.igUserId, { fields });
    const discovery: { username?: string; followers_count?: number; media?: PagedRawPosts } =
      json.business_discovery ?? {};
    return {
      username: discovery.username ?? username,
      followers: discovery.followers_count ?? null,
      posts: (discovery.media?.data ?? []).map((rawPost) => parsePost(rawPost, discovery.username ?? username)),
      next: nextCursor(discovery.media),
    };
  }

  async hashtag(tag: string, limit: number, after: string | null = null): Promise<FeedPage> {
    const name: string = tag.toLowerCase();
    let id: string | null = await this.hashtagCache.id(name);
    if (!id) {
      if ((await this.hashtagCache.usedSince(this.now() - WEEK)) >= 30) {
        throw new MetaError("Instagram limit: 30 different hashtags per 7 days. Reuse hashtags you already watch.");
      }
      const found: { data?: { id?: string }[] } = await this.metaClient.get<{ data?: { id?: string }[] }>(
        "ig_hashtag_search",
        { user_id: this.metaClient.igUserId, q: name },
      );
      const foundId: string | undefined = found.data?.[0]?.id;
      if (!foundId) throw new MetaError(`#${name} not found`);
      id = foundId;
      await this.hashtagCache.save(name, id, this.now());
    }
    await this.hashtagCache.markUsed(name, this.now());
    const base: Record<string, string> = {
      user_id: this.metaClient.igUserId,
      limit: String(limit),
      ...(after ? { after } : {}),
    };
    let json: PagedRawPosts;
    try {
      json = await this.metaClient.get<PagedRawPosts>(`${id}/top_media`, {
        ...base,
        fields: `${HASHTAG_FIELDS},children{media_type,media_url}`,
      });
    } catch {
      json = await this.metaClient.get<PagedRawPosts>(`${id}/top_media`, { ...base, fields: HASHTAG_FIELDS });
    }
    return { posts: (json.data ?? []).map((rawPost) => parsePost(rawPost, null)), next: nextCursor(json) };
  }
}
