import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { TiktokPayload, TiktokProfile } from "./model/tiktok-payload";

/** TikTok Open API v2 client contract. */
export interface TiktokClient {
  configured(): Promise<boolean>;
  check(): Promise<string>;
  profile(): Promise<TiktokProfile>;
  listVideos(fields: string, maxCount: number, cursor?: string): Promise<TiktokPayload>;
  get(path: string, query?: Record<string, string>): Promise<TiktokPayload>;
  post(path: string, body: JsonObject, query?: Record<string, string>): Promise<TiktokPayload>;
}
