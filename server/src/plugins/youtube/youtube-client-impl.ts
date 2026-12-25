import { hiddenStep } from "@/modules/shared/domain/util/hidden-step";
import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import { UnansweredError } from "@/modules/shared/domain/valueobject/unanswered-error";
import type { YoutubeCredentials } from "./model/youtube-credentials";
import { YoutubeAccess } from "./youtube-access";
import type { LinkedAccount } from "@/plugins/model/linked-account";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";

import type { YoutubeClient } from "./youtube-client";
import type { YoutubePayload, YoutubeVideoMetadata } from "./model/youtube-payload";
import { YoutubeError } from "./youtube-error";
import {
  YOUTUBE_API_URL,
  YOUTUBE_REPORTS_URL,
  YOUTUBE_UPLOAD_URL,
  YOUTUBE_UPLOAD_PATH,
  YOUTUBE_UPLOAD_ORIGINS,
} from "./youtube-urls";

/** Resumable uploads: "not all of the file is here yet". */
const UPLOAD_INCOMPLETE: number = 308;

export class YoutubeClientImpl implements YoutubeClient {
  private access: YoutubeAccess;

  constructor(
    credentials: string | YoutubeCredentials,
    private http: typeof fetch = (input, init) => fetch(input, init),
    link: Pick<LinkedAccount, "linked" | "token"> | null = null,
  ) {
    this.access = new YoutubeAccess(typeof credentials === "string" ? { token: credentials } : credentials, http, link);
  }

  get configured(): boolean {
    return this.access.configured;
  }

  ready(): Promise<boolean> {
    return this.access.ready();
  }

  async channel(): Promise<{ title: string; uploads: string }> {
    const result: YoutubePayload = await this.get("channels", { part: "snippet,contentDetails", mine: "true" });
    const channel: JsonObject = result.items?.[0] ?? {};
    const uploads: JsonValue | undefined = asJsonObject(asJsonObject(channel.contentDetails).relatedPlaylists).uploads;
    if (typeof uploads !== "string" || !uploads)
      throw new YoutubeError("No YouTube channel with an uploads playlist was found.");
    const title: JsonValue | undefined = asJsonObject(channel.snippet).title;
    return { title: typeof title === "string" ? title : "YouTube", uploads };
  }

  async check(): Promise<string> {
    return "Token works: " + (await this.channel()).title;
  }

  async report(query: Record<string, string>): Promise<YoutubePayload> {
    return this.payload(await this.call(YOUTUBE_REPORTS_URL, "GET", query));
  }

  async get(path: string, query: Record<string, string> = {}): Promise<YoutubePayload> {
    return this.payload(await this.call(YOUTUBE_API_URL + path, "GET", query));
  }

  async post(path: string, body: JsonObject, query: Record<string, string> = {}): Promise<YoutubePayload> {
    return this.payload(await this.call(YOUTUBE_API_URL + path, "POST", query, JSON.stringify(body)));
  }

  async uploadVideo(video: Blob, metadata: YoutubeVideoMetadata): Promise<string> {
    if (!video.size || !video.type.startsWith("video/")) throw new YoutubeError("A non-empty video file is required.");
    const session: Response = await hiddenStep(
      this.call(
        YOUTUBE_UPLOAD_URL,
        "POST",
        { uploadType: "resumable", part: Object.keys(metadata).join(",") },
        JSON.stringify(metadata),
        { "X-Upload-Content-Type": video.type, "X-Upload-Content-Length": String(video.size) },
      ),
    );
    const location: URL | null = URL.parse(session.headers.get("location") ?? "");
    // Only forward credentials and video bytes to a trusted Google upload endpoint.
    if (
      !location ||
      !YOUTUBE_UPLOAD_ORIGINS.includes(location.origin) ||
      location.pathname !== YOUTUBE_UPLOAD_PATH ||
      location.username ||
      location.password
    )
      throw new YoutubeError("YouTube returned an invalid upload session.");
    const response: Response = await this.call(location.href, "PUT", {}, video).catch((error: unknown) => {
      if (error instanceof UnansweredError) return this.uploadOutcome(location.href, video.size, error);
      throw error;
    });
    if (response.status === UPLOAD_INCOMPLETE)
      throw new YoutubeError("YouTube did not get the whole video. Nothing was posted, so you can try again.");
    // Taken, but an answer that cannot be read does not say which video it became.
    const { id }: YoutubePayload = await this.payload(response).catch(() => ({}));
    if (!id) throw new UnansweredError("YouTube");
    return id;
  }

  /** The upload address still knows what became of an upload whose answer got lost, and gives the same answer again. */
  private uploadOutcome(url: string, size: number, lost: UnansweredError): Promise<Response> {
    return this.call(url, "PUT", {}, undefined, { "Content-Range": `bytes */${size}` }).catch(() => {
      throw lost;
    });
  }

  private async call(
    endpoint: string,
    method: "GET" | "POST" | "PUT",
    query: Record<string, string>,
    body?: string | Blob,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    const url: URL = new URL(endpoint);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    const send: (token: string) => Promise<Response> = async (token) => {
      try {
        return await this.http(url.href, {
          method,
          headers: {
            Authorization: "Bearer " + token,
            ...headers,
            ...(body !== undefined
              ? { "Content-Type": typeof body === "string" ? "application/json; charset=UTF-8" : body.type }
              : {}),
          },
          ...(body !== undefined ? { body } : {}),
          redirect: "manual",
          signal: AbortSignal.timeout(method === "PUT" ? 300_000 : 10_000),
        });
      } catch {
        if (method !== "GET") throw new UnansweredError("YouTube");
        throw new YoutubeError("Could not reach YouTube. Try again shortly.");
      }
    };
    const token: string = await this.access.get();
    let response: Response = await send(token);
    if (response.status === 401 && this.access.canRefresh) {
      await response.body?.cancel().catch(() => {});
      response = await send(await this.access.get(token));
    }
    if (response.status === 401) {
      if (this.access.canRefresh)
        throw new YoutubeError("YouTube rejected the renewed access token. Reauthorize the channel.");
      throw new YoutubeError("YouTube access token is invalid or expired. Replace YOUTUBE_ACCESS_TOKEN.");
    }
    if (response.status === 403 || response.status === 429) {
      const payload: JsonValue = (await response.json().catch(() => null)) as JsonValue;
      const error: JsonObject = asJsonObject(asJsonObject(payload).error);
      const resource: string = url.pathname.split("/").at(-1) ?? "";
      const step: string = ["channels", "playlistItems", "videos", "reports"].includes(resource) ? resource : "request";
      throw new YoutubeError(
        `YouTube ${step} (HTTP ${response.status}). ${denialReason(error, response.status, method, resource)}`,
      );
    }
    if (response.ok || (method === "PUT" && response.status === UPLOAD_INCOMPLETE)) return response;
    const failure: string = "YouTube request failed (HTTP " + response.status + ").";
    // A server error does not say whether the change was made.
    if (method !== "GET" && response.status >= 500) throw new UnansweredError("YouTube", failure);
    throw new YoutubeError(failure);
  }

  private async payload(response: Response): Promise<YoutubePayload> {
    const data: JsonValue = (await response.json().catch(() => null)) as JsonValue;
    if (!data || typeof data !== "object" || Array.isArray(data) || data.error)
      throw new YoutubeError("YouTube returned an invalid response.");
    if (
      (data.id !== undefined && typeof data.id !== "string") ||
      (data.nextPageToken !== undefined && typeof data.nextPageToken !== "string") ||
      (data.items !== undefined &&
        (!Array.isArray(data.items) ||
          data.items.some((item) => !item || typeof item !== "object" || Array.isArray(item))))
    )
      throw new YoutubeError("YouTube returned an invalid response.");
    return data;
  }
}

function denialReason(error: JsonObject, status: number, method: string, resource: string): string {
  // Google uses ErrorInfo in details and legacy reason codes in errors.
  // Only render known reasons. Provider messages can contain sensitive request data.
  for (const entries of [error.details, error.errors]) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      switch (asJsonObject(entry).reason) {
        case "SERVICE_DISABLED":
        case "accessNotConfigured":
          if (resource === "reports")
            return "Enable YouTube Analytics API in the Google Cloud project that issued this token.";
          return "Enable YouTube Data API v3 in the Google Cloud project that issued this token.";
        case "ACCESS_TOKEN_SCOPE_INSUFFICIENT":
        case "insufficientPermissions":
          if (resource === "reports")
            return "Authorize youtube.readonly and yt-analytics.readonly to view daily activity.";
          return method === "GET"
            ? "Authorize the channel with the youtube.readonly scope and replace YOUTUBE_ACCESS_TOKEN."
            : "Authorize the requested YouTube write permission and replace YOUTUBE_ACCESS_TOKEN.";
        case "QUOTA_EXCEEDED":
        case "quotaExceeded":
        case "dailyLimitExceeded":
          return "The Google Cloud project has exhausted its YouTube Data API quota. Check the project quotas.";
        case "RATE_LIMIT_EXCEEDED":
        case "rateLimitExceeded":
        case "userRateLimitExceeded":
          return "YouTube rate limit reached. Wait before retrying.";
        case "authenticatedUserNotChannel":
        case "youtubeSignupRequired":
          return "Authorize a Google account with a YouTube channel and select the intended channel.";
        case "playlistItemsNotAccessible":
          return "The authorized channel cannot read this uploads playlist.";
      }
    }
  }
  return status === 429
    ? "YouTube rate limit reached. Wait before retrying."
    : "Google denied this request without a recognized reason. Check the channel and OAuth project.";
}
