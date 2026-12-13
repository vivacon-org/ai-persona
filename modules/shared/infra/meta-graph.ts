const HOUR = 3_600_000;
export interface MetaPayload {
  id: string;
  post_id?: string;
  video_id?: string;
  access_token?: string;
  permalink?: string;
  permalink_url?: string;
  success?: boolean;
  status_code?: string;
  name?: string;
  username?: string;
  like_count?: number;
  comments_count?: number;
  error?: { message?: string; error_user_msg?: string };
  [key: string]: unknown;
}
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

  async get<T = MetaPayload>(path: string, query: Record<string, string> = {}, token = this.token): Promise<T> {
    return this.call("GET", path, query, token) as Promise<T>;
  }

  async post<T = MetaPayload>(path: string, body: Record<string, string>, token = this.token): Promise<T> {
    return this.call("POST", path, body, token) as Promise<T>;
  }

  async uploadHostedVideo(videoId: string, mediaUrl: string, pageToken: string): Promise<void> {
    const url = `https://rupload.facebook.com/video-upload/${this.version}/${encodeURIComponent(videoId)}`;
    const response = await this.http(url, {
      method: "POST", redirect: "error", headers: { Authorization: `OAuth ${pageToken}`, file_url: mediaUrl },
    });
    const payload = (await response.json().catch(() => ({}))) as { success?: boolean };
    if (!response.ok || payload.success !== true) throw new MetaError(`Facebook could not upload the hosted video (HTTP ${response.status}).`);
  }

  private async call(method: string, path: string, params: Record<string, string>, token: string): Promise<MetaPayload> {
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
    const json = (await res.json().catch(() => ({}))) as MetaPayload;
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
