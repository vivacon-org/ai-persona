import { UnansweredError } from "@/modules/shared/domain/valueobject/unanswered-error";
import { META_GRAPH_URL, META_UPLOAD_URL } from "./meta-urls";
import { MetaAccess } from "./meta-access";
import { MetaError } from "./meta-error";
import type { MetaClient } from "./meta-client";
import type { MetaPayload } from "./model/meta-payload";
import type { UsageStore } from "./usage-store";

const HOUR = 3_600_000;
/** Meta can take a while to publish; longer than this, the answer is taken as lost. */
const POST_TIMEOUT_MS = 120_000;
const UPLOAD_TIMEOUT_MS = 300_000;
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
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    }).catch(() => {
      throw new UnansweredError("Facebook");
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
      throw new MetaError("Meta access token or Instagram user ID is not set: add them in Settings → Connections");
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
    const changes: boolean = method === "POST";
    const response: Response = await this.http(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(changes ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      },
      ...(changes ? { body: queryString, signal: AbortSignal.timeout(POST_TIMEOUT_MS) } : {}),
    }).catch((error: unknown) => {
      throw changes ? new UnansweredError("Meta") : error;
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
    const answer: MetaPayload | null = (await response.json().catch(() => null)) as MetaPayload | null;
    const json: MetaPayload = answer ?? ({} as MetaPayload);
    const message: string = json.error?.error_user_msg || json.error?.message || `HTTP ${response.status}`;
    // A server error, or a success that cannot be read, does not say whether the change was made.
    if (changes && (response.status >= 500 || (response.ok && !answer)))
      throw new UnansweredError("Meta", response.ok ? "" : friendly(message));
    if (!response.ok || json.error) throw new MetaError(friendly(message));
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
