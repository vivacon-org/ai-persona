import type { MediaItem } from "../../shared/domain/media";
import type { AccountProfile, FeedPage, FetchedPost, TrendFeed } from "../domain/trend-feed";
import { MetaError } from "../../shared/infra/meta-error";
import type { MetaGraph } from "../../shared/infra/meta-graph";
import type { SqliteHashtagCache } from "./sqlite-hashtag-cache";

const WEEK = 7 * 86_400_000;

interface RawMediaItem {
  media_type?: string;
  media_url?: string | null;
  thumbnail_url?: string | null;
}

interface RawPost {
  id: string | number;
  username?: string | null;
  permalink?: string | null;
  media_type?: string;
  media_product_type?: string | null;
  caption?: string | null;
  timestamp?: string | null;
  media_url?: string | null;
  thumbnail_url?: string | null;
  like_count?: number;
  comments_count?: number;
  children?: { data?: RawMediaItem[] };
}

interface PagedRawPosts {
  data?: RawPost[];
  paging?: { next?: string; cursors?: { after?: string } };
}

const POST_FIELDS = "id,caption,like_count,comments_count,media_type,media_product_type,timestamp,permalink,media_url,thumbnail_url";
const CHILDREN = "children{media_type,media_url,thumbnail_url}";
// Hashtag media supports fewer fields (no thumbnail_url, no media_product_type).
const HASHTAG_FIELDS = "id,caption,like_count,comments_count,media_type,timestamp,permalink,media_url";

export function parsePost(m: RawPost, username: string | null): FetchedPost {
  const own = (x: RawMediaItem): MediaItem => ({
    type: x.media_type === "VIDEO" ? "VIDEO" : "IMAGE",
    url: x.media_url ?? null,
    thumbnailUrl: x.thumbnail_url ?? null,
  });
  const children: RawMediaItem[] = m.children?.data ?? [];
  const media = m.media_type === "CAROUSEL_ALBUM" && children.length ? children.map(own) : [own(m)];
  return {
    id: String(m.id),
    username: m.username ?? username,
    permalink: m.permalink ?? "",
    mediaType: m.media_type === "VIDEO" || m.media_type === "CAROUSEL_ALBUM" ? m.media_type : "IMAGE",
    productType: m.media_product_type ?? null,
    caption: m.caption ?? "",
    postedAt: Date.parse(String(m.timestamp ?? "").replace(/\+0000$/, "Z")) || Date.now(),
    media: media.filter((x) => x.url || x.thumbnailUrl),
    likes: typeof m.like_count === "number" ? m.like_count : null,
    comments: typeof m.comments_count === "number" ? m.comments_count : 0,
  };
}

/** Meta pages lists; "next" is only there when another page exists. */
const nextCursor = (list: PagedRawPosts | undefined): string | null => (list?.paging?.next && list.paging.cursors?.after) || null;

export class MetaTrendFeed implements TrendFeed {
  constructor(
    private meta: MetaGraph,
    private hashtags: SqliteHashtagCache,
    private now: () => number = Date.now,
  ) {}

  async account(username: string, limit: number, after: string | null = null): Promise<AccountProfile> {
    const page = after ? `.after(${after})` : "";
    const fields = `business_discovery.username(${username}){username,followers_count,media.limit(${limit})${page}{${POST_FIELDS},${CHILDREN}}}`;
    const json = await this.meta.get<{
      business_discovery?: { username?: string; followers_count?: number; media?: PagedRawPosts };
    }>(this.meta.igUserId, { fields });
    const d = json.business_discovery ?? {};
    return {
      username: d.username ?? username,
      followers: d.followers_count ?? null,
      posts: (d.media?.data ?? []).map((m) => parsePost(m, d.username ?? username)),
      next: nextCursor(d.media),
    };
  }

  async hashtag(tag: string, limit: number, after: string | null = null): Promise<FeedPage> {
    const name = tag.toLowerCase();
    let id = await this.hashtags.id(name);
    if (!id) {
      if ((await this.hashtags.usedSince(this.now() - WEEK)) >= 30) {
        throw new MetaError("Instagram limit: 30 different hashtags per 7 days. Reuse hashtags you already watch.");
      }
      const found = await this.meta.get<{ data?: { id?: string }[] }>("ig_hashtag_search", { user_id: this.meta.igUserId, q: name });
      const foundId = found.data?.[0]?.id;
      if (!foundId) throw new MetaError(`#${name} not found`);
      id = foundId;
      await this.hashtags.save(name, id, this.now());
    }
    await this.hashtags.markUsed(name, this.now());
    const base: Record<string, string> = { user_id: this.meta.igUserId, limit: String(limit), ...(after ? { after } : {}) };
    let json: PagedRawPosts;
    try {
      json = await this.meta.get<PagedRawPosts>(`${id}/top_media`, { ...base, fields: `${HASHTAG_FIELDS},children{media_type,media_url}` });
    } catch {
      json = await this.meta.get<PagedRawPosts>(`${id}/top_media`, { ...base, fields: HASHTAG_FIELDS });
    }
    return { posts: (json.data ?? []).map((m) => parsePost(m, null)), next: nextCursor(json) };
  }
}
