import type { MediaItem } from "../domain/model";
import type { AccountProfile, FeedPage, FetchedPost, InsightsFeed, MediaMetrics, TrendFeed } from "../domain/ports";
import type { SqliteHashtagCache } from "./sqlite";

const HOUR = 3_600_000;
const WEEK = 7 * 86_400_000;
type Json = Record<string, any>;
type Fetch = typeof fetch;

export class MetaError extends Error {}

/** Where the last Meta usage reading is shared between copies of the app (Cloudflare runs several at once). */
export interface UsageStore {
  load(): Promise<{ usage: number; at: number } | null>;
  save(v: { usage: number; at: number }): Promise<void>;
}

/** Instagram Graph API (Facebook Login). The token goes in a header, never in a URL or a log line. */
export class MetaGraph {
  /** Highest x-app-usage percentage seen in the last response, and when. */
  usage = 0;
  usageAt = 0;
  private syncedAt = 0;
  private savedAt = 0;
  private savedUsage = -1;

  constructor(
    private token: string,
    readonly igUserId: string,
    readonly version: string,
    private http: Fetch = ((input, init) => fetch(input, init)) as Fetch, // wrapped: Workers reject a detached fetch
    private now: () => number = Date.now,
    private shared: UsageStore | null = null,
  ) {}

  /** Reads the newest usage another copy saw (at most every 30 s), so all copies pause together at 90%. */
  async sync(force = false) {
    if (!this.shared || (!force && this.now() - this.syncedAt < 30_000)) return;
    this.syncedAt = this.now();
    const s = await this.shared.load().catch(() => null);
    if (s && s.at > this.usageAt) {
      this.usage = s.usage;
      this.usageAt = s.at;
      this.savedAt = s.at;
      this.savedUsage = s.usage;
    }
  }

  /** Meta's usage window is one hour: after 90% we pause, and try again one hour after the last reading. */
  get pausedUntil(): number | null {
    return this.usage >= 90 && this.now() - this.usageAt < HOUR ? this.usageAt + HOUR : null;
  }

  get configured() {
    return !!this.token && !!this.igUserId;
  }

  async get(path: string, query: Record<string, string> = {}, token = this.token): Promise<Json> {
    return this.call("GET", path, query, token);
  }

  async post(path: string, body: Record<string, string>, token = this.token): Promise<Json> {
    return this.call("POST", path, body, token);
  }

  async uploadHostedVideo(videoId: string, mediaUrl: string, pageToken: string): Promise<void> {
    const url = `https://rupload.facebook.com/video-upload/${this.version}/${encodeURIComponent(videoId)}`;
    const response = await this.http(url, {
      method: "POST", redirect: "error", headers: { Authorization: `OAuth ${pageToken}`, file_url: mediaUrl },
    });
    const payload = (await response.json().catch(() => ({}))) as Json;
    if (!response.ok || payload.success !== true) throw new MetaError(`Facebook could not upload the hosted video (HTTP ${response.status}).`);
  }

  private async call(method: string, path: string, params: Record<string, string>, token: string): Promise<Json> {
    if (!this.configured) throw new MetaError("META_ACCESS_TOKEN or META_IG_USER_ID is not set (Mac: ~/ai-persona/.env; Cloudflare: npm run cf:secrets and wrangler.jsonc)");
    await this.sync();
    const paused = this.pausedUntil;
    if (paused) throw new MetaError(`Meta rate limit almost reached (${this.usage}%). Paused until ${new Date(paused).toLocaleTimeString()}.`);
    const qs = new URLSearchParams(params).toString();
    const url = `https://graph.facebook.com/${this.version}/${path}${method === "GET" && qs ? "?" + qs : ""}`;
    const res = await this.http(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
      body: method === "POST" ? qs : undefined,
    });
    const before = this.usage;
    this.usage = usageOf(res.headers.get("x-app-usage"));
    this.usageAt = this.now();
    // Save immediately at >=75% (for pause coordination), otherwise throttle to at most once per 60s when usage changed.
    const high = this.usage >= 75 || before >= 75;
    const due = this.usageAt - this.savedAt >= 60_000 && this.usage !== this.savedUsage;
    if (this.shared && (high || due)) {
      this.savedAt = this.usageAt;
      this.savedUsage = this.usage;
      await this.shared.save({ usage: this.usage, at: this.usageAt }).catch(() => {});
    }
    const json = (await res.json().catch(() => ({}))) as Json;
    if (!res.ok || json.error) {
      const msg = json.error?.error_user_msg || json.error?.message || `HTTP ${res.status}`;
      throw new MetaError(friendly(msg));
    }
    return json;
  }
}

function usageOf(header: string | null): number {
  if (!header) return 0;
  try {
    const u = JSON.parse(header);
    return Math.max(u.call_count ?? 0, u.total_cputime ?? 0, u.total_time ?? 0);
  } catch {
    return 0;
  }
}

function friendly(msg: string): string {
  if (/Invalid user id/i.test(msg)) return "Account not readable: it must be a business or creator account (Meta: Invalid user id)";
  return msg;
}

const POST_FIELDS = "id,caption,like_count,comments_count,media_type,media_product_type,timestamp,permalink,media_url,thumbnail_url";
const CHILDREN = "children{media_type,media_url,thumbnail_url}";
// Hashtag media supports fewer fields (no thumbnail_url, no media_product_type).
const HASHTAG_FIELDS = "id,caption,like_count,comments_count,media_type,timestamp,permalink,media_url";

export function parsePost(m: Json, username: string | null): FetchedPost {
  const own = (x: Json): MediaItem => ({
    type: x.media_type === "VIDEO" ? "VIDEO" : "IMAGE",
    url: x.media_url ?? null,
    thumbnailUrl: x.thumbnail_url ?? null,
  });
  const children: Json[] = m.children?.data ?? [];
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
const nextCursor = (list: Json | undefined): string | null => (list?.paging?.next && list.paging.cursors?.after) || null;

export class MetaTrendFeed implements TrendFeed {
  constructor(
    private meta: MetaGraph,
    private hashtags: SqliteHashtagCache,
    private now: () => number = Date.now,
  ) {}

  async account(username: string, limit: number, after: string | null = null): Promise<AccountProfile> {
    const page = after ? `.after(${after})` : "";
    const fields = `business_discovery.username(${username}){username,followers_count,media.limit(${limit})${page}{${POST_FIELDS},${CHILDREN}}}`;
    const json = await this.meta.get(this.meta.igUserId, { fields });
    const d = json.business_discovery ?? {};
    return {
      username: d.username ?? username,
      followers: d.followers_count ?? null,
      posts: (d.media?.data ?? []).map((m: Json) => parsePost(m, d.username ?? username)),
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
      const found = await this.meta.get("ig_hashtag_search", { user_id: this.meta.igUserId, q: name });
      id = found.data?.[0]?.id;
      if (!id) throw new MetaError(`#${name} not found`);
      await this.hashtags.save(name, id, this.now());
    }
    await this.hashtags.markUsed(name, this.now());
    const base: Record<string, string> = { user_id: this.meta.igUserId, limit: String(limit), ...(after ? { after } : {}) };
    let json: Json;
    try {
      json = await this.meta.get(`${id}/top_media`, { ...base, fields: `${HASHTAG_FIELDS},children{media_type,media_url}` });
    } catch {
      json = await this.meta.get(`${id}/top_media`, { ...base, fields: HASHTAG_FIELDS });
    }
    return { posts: (json.data ?? []).map((m: Json) => parsePost(m, null)), next: nextCursor(json) };
  }
}


/** Insights of her own Instagram posts. */
export class MetaInsights implements InsightsFeed {
  constructor(private meta: MetaGraph) {}

  async metrics(mediaId: string): Promise<MediaMetrics> {
    const out: MediaMetrics = { reach: null, likes: null, comments: null, saved: null, shares: null, views: null };
    // Counts that every post has (cheap, never rejected).
    const m = await this.meta.get(mediaId, { fields: "like_count,comments_count" });
    out.likes = m.like_count ?? null;
    out.comments = m.comments_count ?? null;
    // Insights: Meta rejects the whole call when one metric is not offered, so fall back to a smaller set.
    for (const metric of ["reach,saved,shares,views", "reach,saved"]) {
      try {
        const r = await this.meta.get(`${mediaId}/insights`, { metric });
        for (const d of r.data ?? []) {
          const v = d.values?.[0]?.value ?? d.total_value?.value;
          if (typeof v === "number" && d.name in out) (out as unknown as Record<string, number>)[d.name] = v;
        }
        break;
      } catch {
        /* try the smaller set */
      }
    }
    return out;
  }

  async findMediaId(permalink: string): Promise<string | null> {
    const key = (u: string) => u.split("?")[0].replace(/\/$/, "").replace(/^https?:\/\/(www\.)?/, "");
    const r = await this.meta.get(`${this.meta.igUserId}/media`, { fields: "id,permalink", limit: "50" });
    return (r.data ?? []).find((x: Json) => x.permalink && key(x.permalink) === key(permalink))?.id ?? null;
  }
}
