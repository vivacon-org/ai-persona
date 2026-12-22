import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import type { TiktokClient } from "./model/tiktok-client";
import type { TiktokPayload, TiktokProfile } from "./model/tiktok-payload";
import type { TiktokTokenSource } from "./model/tiktok-token-source";
import { TIKTOK_API_URL } from "./social-urls";
import { TiktokAccess } from "./tiktok-access";
import { TiktokError } from "./tiktok-error";

/** Minimal TikTok Open API v2 client: resolves credentials, sends bearer-authenticated calls, and normalizes errors. */
export class TiktokClientImpl implements TiktokClient {
  private access: TiktokAccess;

  constructor(
    credentials: string | TiktokTokenSource,
    private http: typeof fetch = (input, init) => fetch(input, init),
  ) {
    this.access = new TiktokAccess(credentials);
  }

  configured(): Promise<boolean> {
    return this.access.configured();
  }

  async check(): Promise<string> {
    return "Token works: TikTok " + (await this.profile()).name;
  }

  async profile(): Promise<TiktokProfile> {
    const payload: TiktokPayload = await this.get("user/info/", { fields: "open_id,display_name" });
    const user: JsonObject = object(object(payload.data).user);
    if (
      typeof user.open_id !== "string" ||
      !user.open_id ||
      typeof user.display_name !== "string" ||
      !user.display_name
    )
      throw new TiktokError("TikTok omitted the account profile.");
    return { id: user.open_id, name: user.display_name };
  }

  async listVideos(fields: string, maxCount: number, cursor?: string): Promise<TiktokPayload> {
    return this.post("video/list/", { max_count: maxCount, ...(cursor ? { cursor: Number(cursor) } : {}) }, { fields });
  }

  async get(path: string, query: Record<string, string> = {}): Promise<TiktokPayload> {
    return this.call("GET", path, query);
  }

  async post(path: string, body: JsonObject, query: Record<string, string> = {}): Promise<TiktokPayload> {
    return this.call("POST", path, query, JSON.stringify(body));
  }

  private async call(
    method: "GET" | "POST",
    path: string,
    query: Record<string, string>,
    body?: string,
  ): Promise<TiktokPayload> {
    const token: string = await this.access.get();
    const queryString: string = Object.entries(query)
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value).replace(/%2C/g, ",")}`)
      .join("&");
    const url: string = `${TIKTOK_API_URL}${path}${queryString ? "?" + queryString : ""}`;
    let response: Response;
    try {
      response = await this.http(url, {
        method,
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
        headers: {
          Authorization: "Bearer " + token,
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body } : {}),
      });
    } catch {
      throw new TiktokError("Could not reach TikTok. Try again shortly.");
    }
    const payload: JsonValue = (await response.json().catch(() => null)) as JsonValue;
    const data: JsonObject = object(payload);
    const errorCode: JsonValue | undefined = object(data.error).code;
    if (response.status === 401 || errorCode === "access_token_invalid")
      throw new TiktokError("TikTok access token is invalid or expired. Replace TIKTOK_ACCESS_TOKEN.");
    if (errorCode === "scope_not_authorized")
      throw new TiktokError("TikTok permission missing. Authorize user.info.basic and video.list.");
    if (response.status === 429 || errorCode === "rate_limit_exceeded")
      throw new TiktokError("TikTok rate limit reached. Wait before retrying.");
    if (!response.ok || (typeof errorCode === "string" && errorCode !== "ok"))
      throw new TiktokError("TikTok request failed (HTTP " + response.status + ").");
    return data as TiktokPayload;
  }
}

function object(value: JsonValue | undefined): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
