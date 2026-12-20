import type { JsonObject } from "../../../domain/valueobject/json-value";
import type { YoutubePayload, YoutubeVideoMetadata } from "./youtube-payload";

export interface YoutubeClient {
  readonly configured: boolean;
  check(): Promise<string>;
  channel(): Promise<{ title: string; uploads: string }>;
  report(query: Record<string, string>): Promise<YoutubePayload>;
  get(path: string, query?: Record<string, string>): Promise<YoutubePayload>;
  post(path: string, body: JsonObject, query?: Record<string, string>): Promise<YoutubePayload>;
  uploadVideo(video: Blob, metadata: YoutubeVideoMetadata): Promise<string>;
}
