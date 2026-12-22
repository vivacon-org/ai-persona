import type { MetaPayload } from "./model/meta-payload";

/** Meta Graph API client contract. */
export interface MetaClient {
  readonly igUserId: string;
  readonly usage: number;
  readonly pausedUntil: number | null;
  readonly configured: boolean;
  check(): Promise<string>;
  sync(force?: boolean): Promise<void>;
  get<T = MetaPayload>(path: string, query?: Record<string, string>, token?: string): Promise<T>;
  post<T = MetaPayload>(path: string, body: Record<string, string>, token?: string): Promise<T>;
  uploadHostedVideo(videoId: string, mediaUrl: string, pageToken: string): Promise<void>;
}
