import { META_GRAPH_URL, META_UPLOAD_URL } from "./social-urls";
import { MetaAccess } from "./meta-access";
import { MetaError } from "./meta-error";
import type { MetaClient } from "./model/meta-client";
import type { MetaPayload } from "./model/meta-payload";
import type { UsageStore } from "./model/usage-store";

const HOUR = 3_600_000;
type Fetch = typeof fetch;

/**
 * Minimal Meta Graph API client: adds the bearer token, watches the rate-limit header, and turns Meta's error JSON
 * into a short message. Everything about trends or publishing lives in MetaTrendFeed and the publishers.
 */
export class MetaClientImpl implements MetaClient {
  usage: number = 0;
  private access: MetaAccess;
  private usageAt: number = 0;
  private savedAt: number = 0;
  private savedUsage: number = -1;
  private loaded: boolean = false;

  constructor(
    token: string,
    readonly igUserId: string,
    private version: string = "v26.0",
    private http: Fetch = ((input, init) => fetch(input, init)) as Fetch, // wrapped: Workers reject a detached fetch
    private now: () => number = Date.now,
    private shared?: UsageStore,
  ) {
    this.access = new MetaAccess(token, igUserId);
  }

  async sync(force = false): Promise<void> {
    if ((this.loaded && !force) || !this.shared) return;
    this.loaded = true;
    const storedUsage: { usage: number; at: number } | null = await this.shared.load().catch(() => null);
    if (storedUsage && storedUsage.at > this.usageAt) {
      this.usage = storedUsage.usage;
      this.usageAt = storedUsage.at;
      this.savedAt = storedUsage.at;
      this.savedUsage = storedUsage.usage;
    }
  }

  get pausedUntil(): number | null {
    return this.usage >= 90 && this.now() - this.usageAt < HOUR ? this.usageAt + HOUR : null;
  }

  get configured(): boolean {
    return this.access.configured;
  }

  async check(): Promise<string> {
    const token: string = this.access.get();
    if (this.igUserId) {
      const me: MetaPayload = await this.get(this.igUserId, { fields: "username" });
      return `Token works: Instagram @${me.username}`;
    }
    const me: MetaPayload = await this.request("GET", "me", { fields: "name" }, token);
    return `Token works (${me.name}), but the Instagram user ID is empty`;
  }

  async get<T = MetaPayload>(path: string, query: Record<string, string> = {}, token?: string): Promise<T> {
    return this.call("GET", path, query, token) as Promise<T>;
  }

  async post<T = MetaPayload>(path: string, body: Record<string, string>, token?: string): Promise<T> {
    return this.call("POST", path, body, token) as Promise<T>;
  }

  async uploadHostedVideo(videoId: string, mediaUrl: string, pageToken: string): Promise<void> {
    const url: string = `${META_UPLOAD_URL}${this.version}/${encodeURIComponent(videoId)}`;
    const response: Response = await this.http(url, {
      method: "POST",
      redirect: "error",
      headers: { Authorization: `OAuth ${pageToken}`, file_url: mediaUrl },
    });
    const payload: { success?: boolean } = (await response.json().catch(() => ({}))) as { success?: boolean };
    if (!response.ok || payload.success !== true)
      throw new MetaError(`Facebook could not upload the hosted video (HTTP ${response.status}).`);
  }

  private async call(
    method: string,
    path: string,
    params: Record<string, string>,
    token?: string,
  ): Promise<MetaPayload> {
    if (!this.configured)
      throw new MetaError(
        "META_ACCESS_TOKEN or META_IG_USER_ID is not set (Mac: ~/ai-persona/.env; Cloudflare: npm run cf:secrets and wrangler.jsonc)",
      );
    return this.request(method, path, params, this.access.get(token));
  }

  private async request(
    method: string,
    path: string,
    params: Record<string, string>,
    token: string,
  ): Promise<MetaPayload> {
    await this.sync();
    const paused: number | null = this.pausedUntil;
    if (paused)
      throw new MetaError(
        `Meta rate limit almost reached (${this.usage}%). Paused until ${new Date(paused).toLocaleTimeString()}.`,
      );
    const queryString: string = new URLSearchParams(params).toString();
    const url: string = `${META_GRAPH_URL}${this.version}/${path}${method === "GET" && queryString ? "?" + queryString : ""}`;
    const response: Response = await this.http(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      },
      ...(method === "POST" ? { body: queryString } : {}),
    });
    const before: number = this.usage;
    this.usage = usageOf(response.headers.get("x-app-usage"));
    this.usageAt = this.now();
    const high: boolean = this.usage >= 75 || before >= 75;
    const due: boolean = this.usageAt - this.savedAt >= 60_000 && this.usage !== this.savedUsage;
    if (this.shared && (high || due)) {
      this.savedAt = this.usageAt;
      this.savedUsage = this.usage;
      await this.shared.save({ usage: this.usage, at: this.usageAt }).catch(() => {});
    }
    const json: MetaPayload = (await response.json().catch(() => ({}))) as MetaPayload;
    if (!response.ok || json.error) {
      const message: string = json.error?.error_user_msg || json.error?.message || `HTTP ${response.status}`;
      throw new MetaError(friendly(message));
    }
    return json;
  }
}

function usageOf(header: string | null): number {
  if (!header) return 0;
  try {
    const parsedUsage: { call_count?: number; total_cputime?: number; total_time?: number } = JSON.parse(header) as {
      call_count?: number;
      total_cputime?: number;
      total_time?: number;
    };
    return Math.max(parsedUsage.call_count ?? 0, parsedUsage.total_cputime ?? 0, parsedUsage.total_time ?? 0);
  } catch {
    return 0;
  }
}

function friendly(message: string): string {
  if (/Invalid user id/i.test(message))
    return "Account not readable: it must be a business or creator account (Meta: Invalid user id)";
  return message;
}
