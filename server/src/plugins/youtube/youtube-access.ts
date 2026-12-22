import type { YoutubeCredentials } from "./model/youtube-credentials";
import type { JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import type { LinkedAccount } from "@/plugins/model/linked-account";
import { YOUTUBE_TOKEN_URL } from "./youtube-urls";
import { YoutubeError } from "./youtube-error";

/**
 * Each server or Worker instance shares one in-flight exchange and keeps access tokens in memory.
 * The persona's own credentials (access token, or client + refresh token) win; otherwise the linked channel is used.
 */
export class YoutubeAccess {
  private token: string;
  private renewAt: number = Infinity;
  private pending: Promise<string> | null = null;

  constructor(
    private credentials: YoutubeCredentials,
    private http: typeof fetch,
    private link: Pick<LinkedAccount, "linked" | "token"> | null = null,
  ) {
    this.token = credentials.token;
  }

  get canRefresh(): boolean {
    const { clientId, clientSecret, refreshToken }: YoutubeCredentials = this.credentials;
    return Boolean(clientId && clientSecret && refreshToken);
  }

  /** The persona's own credentials are set (a linked channel is checked by ready()). */
  get configured(): boolean {
    return !!this.credentials.token || this.canRefresh;
  }

  async ready(): Promise<boolean> {
    return this.configured || ((await this.link?.linked()) ?? false);
  }

  async get(rejected?: string): Promise<string> {
    if (this.pending) return this.pending;
    if (this.token && this.token !== rejected && Date.now() < this.renewAt) return this.token;
    if (!this.canRefresh && !this.credentials.token && this.link) {
      this.pending = this.fromLink(rejected).finally(() => {
        this.pending = null;
      });
      return this.pending;
    }
    if (!this.canRefresh) {
      if (this.credentials.refreshToken)
        throw new YoutubeError("Set YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET for the YouTube refresh token.");
      throw new YoutubeError("Set the YouTube access token or refresh credentials in Settings → Connections.");
    }
    this.pending = this.exchange().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  private async fromLink(rejected?: string): Promise<string> {
    const linked: { token: string; expiresAt: number | null } | null = (await this.link?.token(rejected)) ?? null;
    if (!linked)
      throw new YoutubeError(
        "Connect YouTube or set the YouTube access token or refresh credentials in Settings → Connections.",
      );
    this.token = linked.token;
    this.renewAt = linked.expiresAt ? linked.expiresAt - 60000 : Date.now() + 5 * 60000;
    return this.token;
  }

  private async exchange(): Promise<string> {
    const { clientId, clientSecret, refreshToken }: YoutubeCredentials = this.credentials;
    const started: number = Date.now();
    let response: Response;
    try {
      response = await this.http(YOUTUBE_TOKEN_URL, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: clientId ?? "",
          client_secret: clientSecret ?? "",
          refresh_token: refreshToken ?? "",
          grant_type: "refresh_token",
        }),
      });
    } catch {
      throw new YoutubeError("Could not reach Google to renew YouTube access. Try again shortly.");
    }
    const data: JsonValue = (await response.json().catch(() => null)) as JsonValue;
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw new YoutubeError("Google returned an invalid YouTube token response.");
    if (data.error === "invalid_grant")
      throw new YoutubeError(
        "Google rejected the refresh token. Reauthorize the channel with the same OAuth client and update YOUTUBE_REFRESH_TOKEN.",
      );
    if (data.error === "invalid_client")
      throw new YoutubeError(
        "Google rejected the YouTube client ID or client secret. Check the OAuth client credentials.",
      );
    if (
      !response.ok ||
      data.error ||
      typeof data.access_token !== "string" ||
      !data.access_token.trim() ||
      typeof data.expires_in !== "number" ||
      !Number.isFinite(data.expires_in) ||
      data.expires_in <= 0
    )
      throw new YoutubeError("Google could not renew YouTube access (HTTP " + response.status + ").");
    const lifetime: number = data.expires_in * 1000;
    this.renewAt = started + lifetime - Math.min(60000, lifetime / 10);
    this.token = data.access_token;
    return this.token;
  }
}
