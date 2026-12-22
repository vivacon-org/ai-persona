import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { YoutubePayload, YoutubeVideoMetadata } from "./model/youtube-payload";

export interface YoutubeClient {
  /** The persona's own YouTube credentials are set. */
  readonly configured: boolean;
  /** Own credentials are set or a channel is linked through OAuth. */
  ready(): Promise<boolean>;
  check(): Promise<string>;
  channel(): Promise<{ title: string; uploads: string }>;
  report(query: Record<string, string>): Promise<YoutubePayload>;
  get(path: string, query?: Record<string, string>): Promise<YoutubePayload>;
  post(path: string, body: JsonObject, query?: Record<string, string>): Promise<YoutubePayload>;
  uploadVideo(video: Blob, metadata: YoutubeVideoMetadata): Promise<string>;
}
